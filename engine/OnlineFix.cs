using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using MonoTorrent;

namespace Korvi;

record OnlineRequest(string Article,string Link,string Title,string? Version);
record OnlineResult(string Name,string InfoHash,long Bytes);

sealed partial class HttpTransfers
{
    // Only the explicit torrent button in the current article can reach this
    // path. No remote script is executed. Keep the share key inside the host.
    internal async Task<OnlineResult> ResolveOnline(OnlineRequest input,string cache,CancellationToken ct){
        var article=Guard.Web(input.Article);
        var link=Guard.Web(input.Link);
        if(article.Host!="online-fix.me" || !article.IsDefaultPort || article.Query!="" || article.Fragment!="" ||
           !Regex.IsMatch(article.AbsolutePath,@"^/(?:games/)?(?:[\w%-]+/){0,3}\d+-[\w%-]+\.html\z",RegexOptions.IgnoreCase) ||
           link.Host!=article.Host || !link.IsDefaultPort || link.Fragment!="" || link.Query!="" ||
           !Regex.IsMatch(link.AbsolutePath,@"^/ext/[a-zA-Z0-9_-]{16,512}={0,2}\z") || input.Title.Length is <2 or >350)
            throw new InvalidDataException("Invalid Online-Fix article or link");
        using var req=new HttpRequestMessage(HttpMethod.Get,link);
        req.Headers.Referrer=article;
        using var response=await client.SendAsync(req,HttpCompletionOption.ResponseHeadersRead,ct);
        if(!response.IsSuccessStatusCode || response.Content.Headers.ContentType?.MediaType!="text/html")
            throw new InvalidDataException("Online-Fix link unavailable");
        var html=Encoding.Latin1.GetString(await ReadBounded(response,256*1024,ct));
        var (folder,key,seconds)=OnlineFolder(html);
        await Task.Delay(TimeSpan.FromSeconds(seconds),ct);
        var (metadata,filename,folderName)=await PublicTorrent(folder,key,ct);
        var torrent=Torrent.Load(metadata);
        var result=CheckOnlineRelease(input,filename,folderName,torrent);
        ct.ThrowIfCancellationRequested();
        // Cache by the public info hash, never by a remote path or access key.
        Guard.SafeDirectory(cache);
        var target=OnlinePath(cache,result.InfoHash);
        var temp=Path.Combine(cache,Guid.NewGuid().ToString("N")+".partial");
        try{
            await File.WriteAllBytesAsync(temp,metadata,ct);
            File.Move(temp,target,true);
        }finally{File.Delete(temp);}
        return result;
    }

    internal static string OnlinePath(string cache,string hash){
        if(!Regex.IsMatch(hash,@"^[a-fA-F0-9]{40}\z"))throw new InvalidDataException("Invalid public hash");
        return Path.Combine(cache,"online-"+hash.ToLowerInvariant()+".torrent");
    }

    internal static (string Folder,string Key,int Seconds) OnlineFolder(string html){
        var targets=Regex.Matches(html,@"onclick=""location\.href=\\'https://mega\.nz/folder/([\w-]{8})#([\w-]{22})\\'""");
        var wait=Regex.Match(html,@"\bvar\s+c\s*=\s*(\d{1,2})\s*;");
        if(targets.Count!=1 || !html.Contains("class=\"dl_timer\"") ||
           !html.Contains("document.getElementById(\"res\").innerHTML") ||
           Regex.IsMatch(html,@"data-sitekey|g-recaptcha|h-captcha|cf-turnstile|type=['""]password",RegexOptions.IgnoreCase) ||
           !int.TryParse(wait.Groups[1].Value,out int seconds) || seconds is <1 or >30)
            throw new InvalidDataException("Unsupported or protected countdown");
        return (targets[0].Groups[1].Value,targets[0].Groups[2].Value,seconds);
    }

    internal static OnlineResult CheckOnlineRelease(OnlineRequest input,string filename,string folder,Torrent torrent){
        if(torrent.IsPrivate || torrent.InfoHashes.V1==null || filename!=torrent.Name+".torrent" ||
           !torrent.Name.EndsWith("_Torrent",StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Unexpected shared torrent");
        Guard.Payload(filename);
        var hash=Torrents.Identity(torrent,null);
        var job=Manager.Validate(new Input(filename,["magnet:?xt=urn:btih:"+hash],Torrent:true,
            InfoHash:hash,AutomaticArticle:input.Article),Guid.NewGuid().ToString("D"),input.Title);
        Torrents.CheckAutomaticContent(torrent,job);
        var game=torrent.Name[..^8];
        if(!folder.StartsWith(game+"_",StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Shared folder does not match the release");
        var version=Regex.Match(folder,@"\b[vV]?(\d+(?:\.\d+)+)\z");
        if(version.Success && input.Version is string v && v.TrimStart('v','V')!=version.Groups[1].Value &&
           !v.TrimStart('v','V').StartsWith(version.Groups[1].Value+".",StringComparison.Ordinal))
            throw new InvalidDataException("Different game version");
        return new OnlineResult(filename,hash,torrent.Size);
    }

    // MEGA public-folder API. Only a single bounded torrent in the root of
    // the shared folder is accepted. Never follow other links from the page.
    async Task<JsonElement> PublicApi(string folder,object command,CancellationToken ct){
        var url="https://g.api.mega.co.nz/cs?id="+Random.Shared.Next()+"&n="+folder;
        using var req=new HttpRequestMessage(HttpMethod.Post,url){Content=new ByteArrayContent(JsonSerializer.SerializeToUtf8Bytes(new[]{command}))};
        using var res=await client.SendAsync(req,HttpCompletionOption.ResponseHeadersRead,ct);
        res.EnsureSuccessStatusCode();
        using var doc=JsonDocument.Parse(await ReadBounded(res,512*1024,ct));
        if(doc.RootElement.ValueKind!=JsonValueKind.Array || doc.RootElement.GetArrayLength()!=1 ||
           doc.RootElement[0].ValueKind!=JsonValueKind.Object)throw new InvalidDataException("Public share unavailable");
        return doc.RootElement[0].Clone();
    }

    static byte[] Base64Url(string s)=>Convert.FromBase64String(s.Replace('-','+').Replace('_','/').PadRight((s.Length+3)/4*4,'='));
    static string Field(JsonElement n,string key)=>n.GetProperty(key).GetString()??throw new InvalidDataException();
    static (byte[] Key,string Name) ShareNode(JsonElement node,byte[] folderKey,bool file){
        var wrapped=Field(node,"k").Split(':');
        if(wrapped.Length!=2)throw new InvalidDataException("Invalid key format");
        using var aes=Aes.Create();
        aes.Key=folderKey;
        var key=aes.DecryptEcb(Base64Url(wrapped[1]),PaddingMode.None);
        if(key.Length!=(file?32:16))throw new InvalidDataException("Invalid node key");
        if(file)for(int i=0;i<16;i++)key[i]^=key[i+16];
        aes.Key=key[..16];
        var attr=aes.DecryptCbc(Base64Url(Field(node,"a")),new byte[16],PaddingMode.None);
        var text=Encoding.UTF8.GetString(attr).TrimEnd('\0');
        if(!text.StartsWith("MEGA{",StringComparison.Ordinal))throw new InvalidDataException("Invalid share attributes");
        using var json=JsonDocument.Parse(text[4..]);
        return (key,Guard.FileName(Field(json.RootElement,"n")));
    }

    async Task<(byte[] Metadata,string Name,string Folder)> PublicTorrent(string folder,string secret,CancellationToken ct){
        var nodes=(await PublicApi(folder,new {a="f",c=1,r=1},ct)).GetProperty("f");
        if(nodes.GetArrayLength()!=2)throw new InvalidDataException("Expected one shared file");
        var root=nodes.EnumerateArray().Single(n=>n.GetProperty("t").GetInt32()==1);
        var file=nodes.EnumerateArray().Single(n=>n.GetProperty("t").GetInt32()==0);
        var size=file.GetProperty("s").GetInt64();
        var handle=Field(file,"h");
        if(Field(file,"p")!=Field(root,"h") || !Regex.IsMatch(handle,@"^[\w-]{8}\z") || size is <1 or >8388608)
            throw new InvalidDataException("Invalid file in share");
        var shareKey=Base64Url(secret);
        var (_,directory)=ShareNode(root,shareKey,false);
        var (key,name)=ShareNode(file,shareKey,true);
        Guard.Payload(name);
        if(!name.EndsWith(".torrent",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("Not a torrent");
        var download=await PublicApi(folder,new {a="g",n=handle,g=1,ssl=2},ct);
        var url=Guard.Web(Field(download,"g"));
        if(!url.Host.EndsWith(".userstorage.mega.co.nz",StringComparison.Ordinal) || !url.IsDefaultPort ||
           url.Fragment!="" || url.Query!="" || download.GetProperty("s").GetInt64()!=size)
            throw new InvalidDataException("Invalid storage endpoint");
        using var response=await Get(new Uri(url.AbsoluteUri+"/0-"+(size-1)),null,null,ct,false);
        var data=await ReadBounded(response,(int)size,ct);
        if(data.Length!=size)throw new InvalidDataException("Incomplete shared file");
        OpenShare(data,key);
        return (data,name,directory);
    }

    // AES-CTR payload, followed by verification of the share's chunk MACs.
    // The file key contains the AES key, eight-byte nonce and reduced MAC.
    internal static void OpenShare(byte[] data,byte[] key){
        using var aes=Aes.Create();
        aes.Key=key[..16];
        byte[] counter=new byte[16],iv=new byte[16],mac=new byte[16];
        key.AsSpan(16,8).CopyTo(counter);
        counter.AsSpan(0,8).CopyTo(iv);
        counter.AsSpan(0,8).CopyTo(iv.AsSpan(8));
        byte[] work=new byte[Math.Min((data.Length+15)&~15,1024*1024)];
        int offset=0;
        for(int step=1;offset<data.Length;step++){
            int n=Math.Min(data.Length-offset,Math.Min(step,8)*128*1024);
            var blocks=work.AsSpan(0,(n+15)&~15);
            for(int i=0;i<blocks.Length;i+=16){
                counter.CopyTo(blocks[i..]);
                for(int j=15;j>=8 && ++counter[j]==0;j--){}
            }
            aes.EncryptEcb(blocks,blocks,PaddingMode.None);
            for(int i=0;i<n;i++)data[offset+i]^=blocks[i];
            aes.EncryptCbc(data.AsSpan(offset,n),iv,blocks,PaddingMode.Zeros);
            for(int i=0;i<16;i++)mac[i]^=blocks[blocks.Length-16+i];
            aes.EncryptEcb(mac,mac,PaddingMode.None);
            offset+=n;
        }
        for(int i=0;i<4;i++){
            mac[i]^=mac[4+i];
            mac[4+i]=(byte)(mac[8+i]^mac[12+i]);
        }
        if(!CryptographicOperations.FixedTimeEquals(mac.AsSpan(0,8),key.AsSpan(24,8)))
            throw new InvalidDataException("Public share integrity check failed");
    }
}
