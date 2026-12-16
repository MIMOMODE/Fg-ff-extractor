using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using MonoTorrent;

namespace Korvi;

// Only a verified public Online-Fix directory torrent may gain a temporary
// HTTP seed. Its URI is local to this HttpClient handler, with no listener.
// MonoTorrent still schedules, hashes, persists and resumes every piece.
sealed partial class HttpTransfers
{
    const string VirtualSeed="korvi.invalid";
    readonly ConcurrentDictionary<string,Mirror> mirrors=new();
    internal Factories TorrentClients()=>Factories.Default.WithHttpClientCreator(family=>
        new HttpClient(new SeedHandler(this,family)){Timeout=TimeSpan.FromSeconds(40)});

    internal IDisposable? AttachMirror(Transfer job,Torrent torrent,CancellationToken ct){
        if(!job.FromOnlineFix || !job.Torrent || torrent.IsPrivate || torrent.HttpSeeds.Count>0 ||
           torrent.Files.Count is <1 or >128 || job.Sources.Length!=1 ||
           !Uri.TryCreate(job.Sources[0],UriKind.Absolute,out var link) ||
           link.Scheme!="https" || link.Host!="uploads.online-fix.me" || link.Port!=2053 ||
           link.Segments.Length!=4 || link.Segments[1]!="torrents/")return null;
        string folder=Guard.FileName(Uri.UnescapeDataString(link.Segments[2].TrimEnd('/')));
        var route=new Uri("https://hosters.online-fix.me:2053/"+Uri.EscapeDataString(folder));
        var files=new Dictionary<string,long>(StringComparer.Ordinal);
        foreach(var f in torrent.Files){
            string name=Path.GetFileName(f.Path);
            if(!Regex.IsMatch(name,@"\.(rar|zip|7z)$",RegexOptions.IgnoreCase) || !files.TryAdd(name,f.Length))return null;
        }
        var key=Guid.NewGuid().ToString("N");
        var mirror=new Mirror(this,key,route,files,job,ct);
        mirrors[key]=mirror;
        torrent.HttpSeeds.Add(new Uri("http://"+VirtualSeed+"/"+key+"/"));
        return mirror;
    }

    sealed class SeedHandler(HttpTransfers http,AddressFamily family):HttpMessageHandler
    {
        HttpClient? regular;
        protected override void Dispose(bool disposing){
            if(disposing)regular?.Dispose();
            base.Dispose(disposing);
        }
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken ct){
            var uri=request.RequestUri!;
            if(uri.Host!=VirtualSeed){
                // Normal tracker traffic uses the library's original transport.
                regular??=Factories.Default.CreateHttpClient(family);
                using var copy=new HttpRequestMessage(request.Method,uri){Content=request.Content,Version=request.Version};
                foreach(var header in request.Headers)copy.Headers.TryAddWithoutValidation(header.Key,header.Value);
                return await regular.SendAsync(copy,HttpCompletionOption.ResponseHeadersRead,ct);
            }
            var parts=uri.Segments;
            var range=request.Headers.Range;
            if(request.Method!=HttpMethod.Get || parts.Length<3 || range?.Unit!="bytes" || range.Ranges.Count!=1 ||
                !http.mirrors.TryGetValue(parts[1].TrimEnd('/'),out var session))
                throw new HttpRequestException("Unknown mirror request");
            var name=Uri.UnescapeDataString(parts[^1]);
            var bounds=range.Ranges.Single();
            return await session.Get(name,bounds.From,bounds.To,ct);
        }
    }

    internal static Dictionary<string,string> MirrorLinks(string html,IReadOnlyDictionary<string,long> files){
        var result=new Dictionary<string,string>(StringComparer.Ordinal);
        foreach(Match match in Regex.Matches(html,@"\bdata-links\s*=\s*'([^']+)'",RegexOptions.IgnoreCase,TimeSpan.FromSeconds(1))){
            using var list=JsonDocument.Parse(WebUtility.HtmlDecode(match.Groups[1].Value));
            foreach(var row in list.RootElement.EnumerateArray()){
                if(!row.TryGetProperty("is_dangerous",out var flag) || flag.ValueKind!=JsonValueKind.False ||
                   !row.TryGetProperty("file_name",out var field) || field.GetString() is not string name ||
                   !files.ContainsKey(name) || !row.TryGetProperty("direct_link",out var link))continue;
                var token=Regex.Match(link.GetString()??"",@"^https://pixeldrain\.com/u/([A-Za-z0-9]{8})\z");
                if(!token.Success)continue;
                var id=token.Groups[1].Value;
                if(result.TryGetValue(name,out var prior) && prior!=id)
                    throw new InvalidDataException("Ambiguous mirror");
                result[name]=id;
            }
        }
        if(result.Count!=files.Count || result.Values.Distinct().Count()!=files.Count)
            throw new InvalidDataException("Incomplete mirror");
        return result;
    }

    sealed class Mirror(HttpTransfers http,string key,Uri index,Dictionary<string,long> files,Transfer job,CancellationToken stopped) : IDisposable
    {
        readonly Lock gate=new();
        Task<Dictionary<string,string>>? discovery;
        public void Dispose(){
            http.mirrors.TryRemove(key,out _);
            Interlocked.Exchange(ref job.MirrorUntil,0);
        }

        async Task<Dictionary<string,string>> Discover(){
            using var timeout=CancellationTokenSource.CreateLinkedTokenSource(stopped);
            timeout.CancelAfter(TimeSpan.FromSeconds(15));
            using var page=await http.client.GetAsync(index,HttpCompletionOption.ResponseHeadersRead,timeout.Token);
            if(page.StatusCode!=HttpStatusCode.OK || page.Content.Headers.ContentType?.MediaType!="text/html")
                throw new InvalidDataException("Host listing unavailable");
            var text=Encoding.UTF8.GetString(await ReadBounded(page,512*1024,timeout.Token));
            return MirrorLinks(text,files);
        }
        public async Task<HttpResponseMessage> Get(string name,long? start,long? end,CancellationToken ct){
            if(!files.TryGetValue(name,out var length) || start is not >=0 || end==null || end<start || end>=length)
                throw new InvalidDataException("Invalid mirror range");
            using var token=CancellationTokenSource.CreateLinkedTokenSource(stopped,ct);
            Task<Dictionary<string,string>> lookup;
            lock(gate)lookup=discovery??=Discover();
            var links=await lookup.WaitAsync(token.Token);
            var response=await http.Get(new Uri("https://pixeldrain.com/api/file/"+links[name]),start,end,token.Token,false);
            try{
                CheckRange(response,start.Value,end.Value,length);
                var headers=response.Content.Headers;
                string? declared=headers.ContentDisposition?.FileNameStar??headers.ContentDisposition?.FileName;
                if(headers.ContentLength!=end-start+1 || declared!=null && declared.Trim('"')!=name)
                    throw new InvalidDataException("Unexpected mirror file");
                Interlocked.Exchange(ref job.MirrorUntil,Environment.TickCount64+10000);
                return response;
            }catch{response.Dispose();throw;}
        }
    }
}
