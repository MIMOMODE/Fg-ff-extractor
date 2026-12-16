#if DEBUG
using System.Text;
using System.Security.Cryptography;
using MonoTorrent;
using MonoTorrent.Client;

namespace Korvi;

static partial class Checks
{
    static async Task OnlineTests(string root,ClientEngine seed, CancellationToken ct){
        const string html="""<div class="dl_timer"><script>document.getElementById("res").innerHTML = '<button onclick="location.href=\'https://mega.nz/folder/abcdefgh#abcdefghijklmnopqrstuv\'">'; var c = 5;</script>""";
        Expect(HttpTransfers.OnlineFolder(html).Seconds==5,"Recognize the ordinary Online-Fix countdown");
        foreach(var invalid in new[]{html+html,html+"<div class='g-recaptcha'>",html.Replace("mega.nz/","mega.nz.example/"),
            html.Replace("var c = 5","var c = 900")}){
            await Reject(()=>Task.Run(()=>HttpTransfers.OnlineFolder(invalid)),"Reject ambiguous, challenged or unsupported share page");
        }
        var key=Convert.FromHexString("303132333435363738396162636465663132333435363738d05211e72c93a96f");
        var data=Convert.FromHexString("757075b8187a5ef0d1973928");
        var changed=data.ToArray();changed[1]^=1;
        HttpTransfers.OpenShare(data,key);
        Expect(data.SequenceEqual("sample bytes"u8.ToArray()),"Check the public metadata MAC before parsing");
        await Reject(()=>Task.Run(()=>HttpTransfers.OpenShare(changed,key)),"Reject corrupt public metadata");
        Expect(SparseParts.IsDataFile("Client.part01.exe",1L<<30,true) &&
            SparseParts.IsDataFile("Client.part02.rar",1L<<30,true) &&
            !SparseParts.IsDataFile("Client.part02.exe",1L<<30,true),"Only the first self-extracting volume uses sparse storage");
        var request=new OnlineRequest("https://online-fix.me/games/demo/123-demo-client-po-seti.html",
            "https://online-fix.me/ext/abcdefghijklmnop","Demo (Client)","v1.30.164289");
        var prefix="d4:infod5:filesld6:lengthi4e4:pathl17:Client.part01.exeeed6:lengthi4e4:pathl17:Client.part02.rareee4:name14:Client_Torrent12:piece lengthi16384e6:pieces20:";
        var bytes=Encoding.ASCII.GetBytes(prefix).Concat(SHA1.HashData("stubdata"u8)).Concat("ee"u8.ToArray()).ToArray();
        var torrent=Torrent.Load(bytes);
        var name=torrent.Name+".torrent";
        var result=HttpTransfers.CheckOnlineRelease(request,name,"Client_Demo_Torrent 1.30",torrent);
        Expect(result.Bytes==8 && result.Name==name,"Match a single shared multipart client and its version");
        foreach(var invalid in new[]{request with{Version="v1.31.12"},request with{Title="Demo (Other)"},request with{
            Article="https://online-fix.me/games/demo/123-demo-po-seti.html"}})
            await Reject(()=>Task.Run(()=>HttpTransfers.CheckOnlineRelease(invalid,name,"Client_Demo_Torrent 1.30",torrent)),"Reject unrelated client or version");
        foreach(var bad in new[]{"Client.part03.rar","Client.part02.exe","Random.part02.rar"}){
            var other=Torrent.Load(Encoding.Latin1.GetBytes(Encoding.Latin1.GetString(bytes).Replace("Client.part02.rar",bad)));
            await Reject(()=>Task.Run(()=>HttpTransfers.CheckOnlineRelease(request,name,"Client_Demo_Torrent 1.30",other)),"Reject gaps, extra executables and unrelated parts");
        }
        var source=Path.Combine(root,"online-seed");
        Directory.CreateDirectory(Path.Combine(source,torrent.Name));
        File.WriteAllText(Path.Combine(source,torrent.Name,"Client.part01.exe"),"stub");
        File.WriteAllText(Path.Combine(source,torrent.Name,"Client.part02.rar"),"data");
        var seeder=await seed.AddAsync(torrent,source);
        await seeder.StartAsync();
        try{
            while(seeder.State!=TorrentState.Seeding)await Task.Delay(40,ct);
            var db=Path.Combine(root,"online-db");
            using var app=new Manager(db,root,new Peer());
            var cache=Path.Combine(db,"metadata");
            Directory.CreateDirectory(cache);
            var staged=HttpTransfers.OnlinePath(cache,result.InfoHash);
            File.WriteAllBytes(staged,bytes);
            var input=new Input(name,["magnet:?xt=urn:btih:"+result.InfoHash],Torrent:true,InfoHash:result.InfoHash,AutomaticArticle:request.Article);
            app.Add(Guid.NewGuid().ToString("D"),request.Title,[input]);
            var item=app.List().Single();
            app.Tick();
            await Wait(app);
            Expect(item.State=="Complete" && item.Bytes==8 && !File.Exists(staged) && item.ReviewedHash==result.InfoHash,
                "Staged Online-Fix torrent downloaded from a loopback peer without review");
        }finally{
            await seeder.StopAsync(TimeSpan.FromSeconds(2));
            await seed.RemoveAsync(seeder);
        }
    }
}
#endif
