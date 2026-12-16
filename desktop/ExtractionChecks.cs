#if DEBUG
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.Json;
using MonoTorrent;
using MonoTorrent.BEncoding;
using MonoTorrent.Client;

namespace Korvi;

static partial class Checks
{
    static async Task ExtractionTests(string root){
        var dir=Path.Combine(root,"archive-checks");
        Directory.CreateDirectory(dir);
        FileInfo WriteZip(string name,params (string Key,string Text)[] entries){
            var path=Path.Combine(dir,name);
            using var zip=ZipFile.Open(path,ZipArchiveMode.Create);
            foreach(var (key,text) in entries){
                using var writer=new StreamWriter(zip.CreateEntry(key).Open());
                writer.Write(text);
            }
            return new FileInfo(path);
        }
        var game=WriteZip("Example.v1.0-OFME.zip",("Example/Data/demo.txt","original"),("Example/intact.txt","untouched"));
        var patch=WriteZip("Example_Fix_Repair_Steam.zip",("Fix Repair/Data/demo.txt","fixed"),("Fix Repair/Data/more.txt","extra"));
        string Target()=>Path.Combine(dir,Guid.NewGuid().ToString("N"));
        var folder=Target();
        var output=Path.Combine(folder,"Game","Example");
        await OnlineExtraction.Extract([patch,game],folder,default);
        Expect(File.ReadAllText(Path.Combine(output,"Data/demo.txt"))=="fixed" &&
            File.ReadAllText(Path.Combine(output,"Data/more.txt"))=="extra" &&
            File.ReadAllText(Path.Combine(output,"intact.txt"))=="untouched","Apply matching wrapped Fix Repair to the new game directory");
        Expect(File.ReadAllText(Path.Combine(output,"Data/demo.txt:Zone.Identifier")).Contains("ZoneId=3"),
            "Replaced files retain their Windows download marks");
        await Reject(()=>OnlineExtraction.Extract([game,patch],folder,default),"Never overwrite an existing game directory");
        Expect(File.ReadAllText(Path.Combine(output,"Data/demo.txt"))=="fixed","Existing install stays intact");
        var another=WriteZip("Another_Fix_Repair.zip",("x.txt","no"));
        await Reject(()=>OnlineExtraction.Extract([game,another],Target(),default),"Reject another game's repair");
        await Reject(()=>OnlineExtraction.Extract([game,patch,another],Target(),default),"Reject ambiguous repairs");
        await Reject(()=>OnlineExtraction.Extract([game],Target(),new CancellationToken(true)),"Respect cancellation before publishing");
        var malicious=WriteZip("Example_Fix_Repair_Generic.zip",("../escape.txt","no"));
        var unsafeFolder=Target();
        await Reject(()=>OnlineExtraction.Extract([game,malicious],unsafeFolder,default),"Reject unsafe member in repair");
        Expect(!Directory.EnumerateFileSystemEntries(unsafeFolder).Any(),"Failed repair never publishes a partial game");
        var flat=WriteZip("Flat.zip",("Data/text.txt","regular"),("readme.txt","guide"));
        var flatPatch=WriteZip("Flat_Fix_Repair.zip",("Data/text.txt","patched"));
        var clean=Target();
        await OnlineExtraction.Extract([flat,flatPatch],clean,default);
        Expect(File.ReadAllText(Path.Combine(clean,"Game/Data/text.txt"))=="patched","Keep a flat game layout intact");
        var basic=Target();
        await OnlineExtraction.Extract([game],basic,default);
        Expect(File.ReadAllText(Path.Combine(basic,"Game/Example/Data/demo.txt"))=="original","A release without repair still extracts");
        // Benign fixtures simulate a security product or other process removing,
        // blocking or altering a repair between its extraction and final read-back.
        foreach(string kind in new[]{"removed","locked","changed"}){
            var parent=Target();
            string repairDir=Path.Combine(parent,"patch"),gameDir=Path.Combine(parent,"base");
            Directory.CreateDirectory(gameDir);
            var expected=new Dictionary<string,byte[]>();
            await Archives.Unpack([patch],repairDir,true,default,expected);
            var victim=Path.Combine(repairDir,"Fix Repair","Data","more.txt");
            if(kind=="removed")File.Delete(victim);
            if(kind=="changed")File.WriteAllText(victim,"other"); // same length
            using var locked=kind=="locked"?File.Open(victim,FileMode.Open,FileAccess.Read,FileShare.Delete):null;
            try{
                await OnlineExtraction.ApplyRepair(repairDir,gameDir,"example",expected,default);
                throw new Exception("Unexpected success after a repair was "+kind);
            }catch(RepairCheckException){
                Expect(true,"Detect a "+kind+" repair member before publishing the game");
            }
        }

        var conflict=WriteZip("Example_Fix_Repair_Conflict.zip",("Fix Repair/Data","blocked by directory"));
        var blocked=Target();
        using(var app=new Manager(blocked,dir,new Peer())){
            app.Configure(new Options{ExtractOnlineFix=true});
            FileInfo[] pair=[game,conflict];
            app.Add(Guid.NewGuid().ToString(),"Repair check",
                pair.Select(a=>new Input(a.Name,["https://online-fix.me/files/"+a.Name])).ToArray());
            foreach(var item in app.List()){
                Directory.CreateDirectory(app.Folder(item));
                var archive=pair.Single(a=>a.Name==item.Name);
                File.Copy(archive.FullName,Path.Combine(app.Folder(item),item.Name));
                item.Size=item.Bytes=archive.Length;
                item.State="Complete";
            }
            app.Tick();await Wait(app);
            var row=app.List().First();
            Expect(row.RepairCheckFailed && row.ExtractionFailed && !row.Unpacked && row.Detail.Contains("Windows Security"),
                "Report a blocked repair separately from the completed transfer");
            Expect(!Directory.Exists(Path.Combine(app.Folder(row),"Game")) &&
                !Directory.EnumerateDirectories(app.Folder(row),".fg-unpack-*").Any(),
                "A failed repair leaves no published game or staging directory");
            var cmd=JsonSerializer.SerializeToElement(new{type="poll"});
            var status=JsonSerializer.SerializeToElement(Bridge.TestDispatch(app,cmd));
            var progress=status.GetProperty("progress")[0];
            Expect(progress.GetProperty("state").GetString()=="Failed" &&
                progress.GetProperty("issue").GetString()==row.Detail,"Extension poll reports repair verification failure");
        }
        using(var app=new Manager(blocked,dir,new Peer())){
            var row=app.List().First();
            app.Tick();
            Expect(row.RepairCheckFailed && !row.Busy,"Do not automatically repeat a blocked repair after restart");
            await Reject(()=>{app.Control(row.Id,"extract");return Task.CompletedTask;},
                "No retry shortcut for a failed repair verification");
        }
        var db=Target();
        using(var app=new Manager(db,dir,new Peer{Content=File.ReadAllBytes(game.FullName)})){
            app.Configure(new Options {Extract=true});
            app.Add(Guid.NewGuid().ToString(),"Example",[new Input(game.Name,["https://online-fix.me/files/Example.zip"])]);
            app.Tick();await Wait(app);
            var file=app.List().Single();
            app.Tick();await Wait(app);
            Expect(file.State=="Complete" && !file.Unpacked && !file.ExtractionFailed,
                "General archive preference cannot turn on Online-Fix extraction");
            app.Configure(new Options{ExtractOnlineFix=true,Mode=DownloadMode.Gaming});
            app.Tick();await Wait(app);
            Expect(!file.Unpacked,"Gaming defers Online-Fix extraction");
        }
        using(var app=new Manager(db,dir,new Peer())){
            Expect(app.Settings.ExtractOnlineFix && !app.Settings.Extract,"Online-Fix option persists independently");
            var row=app.List().Single();
            app.Configure(app.Settings with{Mode=DownloadMode.Balanced});
            var path=Path.Combine(app.Folder(row),"Game");
            Directory.CreateDirectory(path);
            app.Tick();await Wait(app);
            Expect(row.ExtractionFailed && !row.Unpacked && row.State=="Complete","Report a blocked extraction without redownloading");
            app.Tick();Expect(!row.Busy,"Failed extraction never loops in the scheduler");
            Directory.Delete(path);
            app.Control(row.Id,"extract");app.Tick();await Wait(app);
            Expect(row.Unpacked && !row.ExtractionFailed && File.Exists(Path.Combine(path,"Example/intact.txt")),
                "Retry extraction reuses the original completed download");
        }
    }

    static async Task SplitRarTests(string root,ClientEngine seed,CancellationToken ct){
        string sample=Path.Combine(root,"sample");
        if(!Directory.Exists(sample)){report.Add("SKIP Encrypted RAR fixture unavailable");return;}
        var inputs=new DirectoryInfo(sample).GetFiles("*.rar").OrderBy(f=>f.Name).ToArray();
        Expect(inputs.Length>=3,"Generated encrypted multipart RAR and repair fixture");
        await Reject(()=>OnlineExtraction.Extract(inputs.Where(f=>!f.Name.Contains("part2")).ToArray(),
            Path.Combine(sample,"broken"),ct),"Reject a gap in a multipart archive");
        var host=Path.Combine(sample,"host");
        string prefix=Path.Combine(host,"Example");
        Directory.CreateDirectory(Path.Combine(prefix,"Fix Repair"));
        var files=new BEncodedList();
        using var data=new MemoryStream();
        foreach(var f in inputs){
            string[] components=f.Name.Contains("Fix_Repair")?["Fix Repair",f.Name]:[f.Name];
            var parts=new BEncodedList();
            foreach(string p in components)parts.Add(new BEncodedString(p));
            files.Add(new BEncodedDictionary{["length"]=new BEncodedNumber(f.Length),["path"]=parts});
            var bytes=File.ReadAllBytes(f.FullName);
            data.Write(bytes);
            File.WriteAllBytes(Path.Combine(prefix,Path.Combine(components)),bytes);
        }
        var info=new BEncodedDictionary{["name"]=new BEncodedString("Example"),["files"]=files,
            ["piece length"]=new BEncodedNumber(65536),["pieces"]=new BEncodedString(SHA1.HashData(data.ToArray()))};
        var metadata=new BEncodedDictionary{["info"]=info}.Encode();
        var torrent=Torrent.Load(metadata);
        var seeder=await seed.AddAsync(torrent,host);
        await seeder.StartAsync();
        try{
            while(seeder.State!=TorrentState.Seeding)await Task.Delay(40,ct);
            using var app=new Manager(Path.Combine(sample,"db"),Path.Combine(sample,"downloads"),new Peer{Content=metadata});
            app.Configure(new Options{ExtractOnlineFix=true,Mode=DownloadMode.FullSpeed});
            var input=new Input("Example.v1.0-OFME.torrent",["https://uploads.online-fix.me:2053/torrents/Example/Example.v1.0-OFME.torrent"],
                Torrent:true,AutomaticArticle:"https://online-fix.me/games/demo/123-example.html");
            app.Add(Guid.NewGuid().ToString(),"Example",[input]);
            var row=app.List().Single();
            app.Tick();await Wait(app);
            Expect(row.State=="Complete" && row.HasArchive && row.Bytes==data.Length,"Receive every encrypted volume via the real torrent engine");
            var folder=app.Folder(row);
            File.WriteAllText(Path.Combine(folder,row.TorrentDirectory,"Other_Fix_Repair.rar"),"stray");
            app.Tick();await Wait(app);
            var extracted=Path.Combine(folder,"Game","Example");
            Expect(row.Unpacked && row.Detail=="Fix Repair applied","Automatic encrypted RAR extraction uses only reviewed torrent members");
            Expect(File.ReadAllText(Path.Combine(extracted,"keep.txt"))==string.Concat(Enumerable.Repeat("safe test data",2000)),
                "Verify every decrypted byte across the RAR volume boundary");
            Expect(File.ReadAllText(Path.Combine(extracted,"Data/replace.txt"))=="repaired" &&
                File.ReadAllText(Path.Combine(extracted,"Data/added.txt"))=="added","Apply a password-protected repair with encrypted headers");
            Expect(torrent.Files.All(f=>File.ReadAllBytes(Path.Combine(folder,row.TorrentDirectory,torrent.Name,f.Path))
                .SequenceEqual(File.ReadAllBytes(Path.Combine(prefix,f.Path)))),"Preserve the original verified archives");
        }finally{
            await seeder.StopAsync(TimeSpan.FromSeconds(2));await seed.RemoveAsync(seeder);
        }
    }
}
#endif
