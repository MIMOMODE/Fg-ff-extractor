#if DEBUG
using System.Net;
using System.Text;

namespace Korvi;

static partial class Checks
{
    const string KeeperHtml="""
        <h2><span>Game 19 (Update 4) - [DODI Repack].torrent</span></h2>
        <div id="download-countdown" data-has-captcha="false" data-has-password="false"
         data-code="abcdefgh1234" data-countdown="1" data-rand="abc&amp;def" data-method="Free download"></div>
        """;
    const string KeeperSource="https://filekeeper.net/abcdefgh1234/Game_19_(Update_4)_-_[DODI_Repack].torrent";

    sealed class KeeperHandler:HttpMessageHandler
    {
        public int Calls;
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req,CancellationToken token){
            var url=req.RequestUri!;
            static HttpResponseMessage Redirect(string location){
                var r=new HttpResponseMessage(HttpStatusCode.Found);
                r.Headers.Location=new Uri(location);
                return r;
            }
            Calls++;
            if(Calls==1 && url.AbsoluteUri==KeeperSource){
                var r=Redirect("https://filekeeper.net/download");
                r.Headers.Add("Set-Cookie","test=onlyhere; Secure; Path=/");
                return r;
            }
            if(url.AbsoluteUri=="https://filekeeper.net/download" &&
               req.Headers.GetValues("Cookie").Single()=="test=onlyhere"){
                if(Calls==2 && req.Method==HttpMethod.Get)
                    return new(HttpStatusCode.OK){Content=new StringContent(KeeperHtml,Encoding.UTF8,"text/html")};
                if(Calls==3 && req.Method==HttpMethod.Post &&
                    (await req.Content!.ReadAsStringAsync(token)).Contains("rand=abc%26def"))
                    return Redirect("https://edge01.fetchio.cc/f/test?sig=local");
            }
            if(Calls==4 && url.Host=="edge01.fetchio.cc" && !req.Headers.Contains("Cookie"))
                return new(HttpStatusCode.OK){Content=new ByteArrayContent("metadata"u8.ToArray())};
            throw new InvalidDataException("Unexpected FileKeeper request");
        }
    }

    static async Task KeeperTests(){
        var handler=new KeeperHandler();
        using var http=new HttpTransfers(()=>0,handler);
        var result=await http.Metadata(KeeperSource,CancellationToken.None);
        Expect(handler.Calls==4 && result.SequenceEqual("metadata"u8.ToArray()),
            "FileKeeper uses an isolated session and keeps the cookie off the CDN");
        var expected=new Uri(KeeperSource).Segments[^1];
        foreach(string invalid in new[]{KeeperHtml.Replace("Game 19","Game 20"),KeeperHtml.Replace("false","true"),
            KeeperHtml.Replace("abcdefgh1234","other"),KeeperHtml.Replace("countdown=\"1","countdown=\"301"),KeeperHtml+KeeperHtml})
            await Reject(()=>Task.Run(()=>HttpTransfers.FreeForm(invalid,"abcdefgh1234",expected)),
                "Reject mismatched or gated FileKeeper page");
        var pack=new RepackSelection(289L*(1L<<30)/10,45L<<30,["english.doi","dutch.doi","polish.doi"],true);
        (string Path,long Length)[] subset=[("Setup.exe",5428416),("data1.doi",30013992818),
            ("Dutch.doi",1114236248),("English.doi",3337652893)];
        pack.Check(subset);
        Expect(true,"Audio choices allow a subset matching a truncated size");
        await Reject(()=>Task.Run(()=>pack.Check(subset.Append(("Unexpected.doi",512L)))),"Reject unadvertised voice");
        await Reject(()=>Task.Run(()=>pack.Check(subset.SkipLast(1))),"Reject missing English voice");
        await Reject(()=>Task.Run(()=>(pack with {AudioOnly=false}).Check(subset)),"Explicit filenames remain mandatory");
    }
}
#endif
