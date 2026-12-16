using System.Net;
using System.Text;
using System.Text.RegularExpressions;

namespace Korvi;

sealed partial class HttpTransfers
{
    static readonly Uri FileKeeperEndpoint=new("https://filekeeper.net/download");
    internal static bool FileKeeperPage(Uri page)=>page.Scheme=="https" && page.IsDefaultPort &&
        page.Host=="filekeeper.net" && page.Query=="" && page.Fragment=="" && page.UserInfo=="" &&
        Regex.IsMatch(page.AbsolutePath,@"^/[A-Za-z0-9_-]{4,80}/[^/]+\.torrent\z",RegexOptions.IgnoreCase);

    internal static string DisplayName(string value)=>
        Regex.Replace(value.Normalize().Replace('_',' '),@"\s+"," ").Trim();

    // This is an HTML landing page even when its slug ends in .torrent.
    // Cookies and the signed CDN link are private to this one attempt.
    async Task<byte[]> FileKeeperMetadata(Uri page,CancellationToken ct){
        string expected=Uri.UnescapeDataString(page.Segments[^1]);
        Guard.Payload(expected);
        var jar=new CookieContainer();
        async Task<HttpResponseMessage> Send(Uri target,HttpContent? form=null){
            using var request=new HttpRequestMessage(form==null?HttpMethod.Get:HttpMethod.Post,target){Content=form};
            var cookie=jar.GetCookieHeader(target);
            if(cookie.Length>0)request.Headers.Add("Cookie",cookie);
            using var timeout=CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(30));
            var res=await client.SendAsync(request,HttpCompletionOption.ResponseHeadersRead,timeout.Token);
            try{
                if(res.Headers.TryGetValues("Set-Cookie",out var values))
                    foreach(var value in values)jar.SetCookies(target,value);
                return res;
            }catch{res.Dispose();throw;}
        }
        using(var first=await Send(page)){
            if((int)first.StatusCode is not (301 or 302 or 303 or 307 or 308) ||
               first.Headers.Location is not Uri loc || new Uri(page,loc).AbsoluteUri!=FileKeeperEndpoint.AbsoluteUri)
                throw new InvalidDataException("FileKeeper did not return the expected download page");
        }
        string html;
        using(var response=await Send(FileKeeperEndpoint)){
            response.EnsureSuccessStatusCode();
            if(response.Content.Headers.ContentType?.MediaType!="text/html")
                throw new InvalidDataException("Unexpected FileKeeper page");
            html=Encoding.UTF8.GetString(await ReadBounded(response,1800000,ct));
        }
        var (seconds,fields)=FreeForm(html,page.Segments[1].TrimEnd('/'),expected);
        await Task.Delay(TimeSpan.FromMilliseconds(seconds*1000+300),ct);
        using var result=await Send(FileKeeperEndpoint,new FormUrlEncodedContent(fields));
        if((int)result.StatusCode is not (302 or 303) || result.Headers.Location is not {IsAbsoluteUri:true} signed ||
           signed.Scheme!="https" || !signed.IsDefaultPort || signed.UserInfo!="" || signed.Fragment!="" ||
           !Regex.IsMatch(signed.Host,@"^edge[0-9]+\.fetchio\.cc\z") ||
           !Regex.IsMatch(signed.AbsolutePath,@"^/f/[^/]+\z") || !Regex.IsMatch(signed.Query,@"[?&]sig=[^&]+"))
            throw new InvalidDataException("FileKeeper did not release a signed torrent link");
        // Do not forward the FileKeeper cookie or follow a CDN redirect.
        using var payload=await Get(Guard.Web(signed.AbsoluteUri),null,null,ct,allowRedirects:false);
        return await ReadBounded(payload,8*1024*1024,ct);
    }

    internal static (int Seconds,Dictionary<string,string> Fields) FreeForm(string html,string code,string expected){
        const RegexOptions options=RegexOptions.IgnoreCase|RegexOptions.CultureInvariant;
        var limit=TimeSpan.FromMilliseconds(350);
        var forms=Regex.Matches(html,@"<div\b[^>]{0,4096}\sid\s*=\s*[""']download-countdown[""'][^>]{0,4096}>",options,limit);
        if(forms.Count!=1)throw new InvalidDataException("FileKeeper requires verification or the torrent is unavailable");
        var data=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        foreach(Match attr in Regex.Matches(forms[0].Value,@"\sdata-([\w-]+)\s*=\s*([""'])(.*?)\2",options,limit)){
            if(!data.TryAdd(attr.Groups[1].Value,WebUtility.HtmlDecode(attr.Groups[3].Value)))
                throw new InvalidDataException("Duplicate FileKeeper field");
        }
        string Field(string name)=>data.GetValueOrDefault(name,"");
        if(Field("has-captcha")!="false" || Field("has-password")!="false")
            throw new InvalidDataException("FileKeeper requires verification");
        var headings=Regex.Matches(html,@"<h[123]\b[^>]{0,512}>([\s\S]{0,2048}?)</h[123]>",options,limit);
        bool named=headings.Cast<Match>().Any(m=>DisplayName(WebUtility.HtmlDecode(
            Regex.Replace(m.Groups[1].Value,@"<[^>]*>","")))==DisplayName(expected));
        if(!named || Field("code")!=code || !int.TryParse(Field("countdown"),out var seconds) || seconds is <1 or >300)
            throw new InvalidDataException("FileKeeper torrent details do not match the requested file");
        return (seconds,new(){
            ["op"]="download2",["id"]=code,["rand"]=Field("rand"),["referer"]=Field("referer"),
            ["method_free"]=Field("method"),["down_direct"]="1"
        });
    }
}
