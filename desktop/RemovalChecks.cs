#if DEBUG
namespace Korvi;

static partial class Checks
{
    static async Task RemovalTests(string root,byte[] content,byte[] metadata){
        var db=Path.Combine(root,"removal-db");
        var folder=Path.Combine(root,"removal-files");
        string batch()=>Guid.NewGuid().ToString();
        Input file(string name)=>new(name+".bin",["https://mirror.test/demo"]);
        var peer=new Peer{HoldTail=true,Content=content};
        using(var manager=new Manager(db,folder,peer)){
            manager.Configure(new(){Mode=DownloadMode.FullSpeed});
            manager.Add(batch(),"Active",[file("one"),file("two"),file("three"),file("four"),file("five")]);
            var all=manager.List();
            manager.Control(all[1].Id,"pause");
            manager.Tick();
            await peer.TailRequested.Task.WaitAsync(TimeSpan.FromSeconds(8));
            var dir=manager.Folder(all[0]);
            var other=Path.Combine(dir,"unrelated.txt");
            File.WriteAllText(other,"keep");
            var old=Path.Combine(dir,".fg-"+all[1].Id+".12");
            File.WriteAllText(old,"partial");
            manager.Control(all[2].Id,"pause");
            await manager.RemoveAsync(all,true).WaitAsync(TimeSpan.FromSeconds(8));
            Expect(manager.List().Length==0 && all.All(x=>!x.Busy && !x.Removing),"Delete live transfers and a pause in progress without manual cancellation");
            Expect(Directory.GetFiles(dir).SequenceEqual([other]),"Remove partial ranges and legacy chunks while keeping unrelated files");
            manager.Add(batch(),"Selection",[file("a"),file("b"),file("c")]);
            manager.ControlMany(manager.List(),"pause");
            manager.ControlMany(manager.List(),"remove");
            Expect(manager.List().Length==0,"Removing multiple paused rows does not mutate the enumeration");
            manager.Add(batch(),"Pending",[file("queued")]);
            await manager.RemoveAsync(manager.List(),true);
            Expect(manager.List().Length==0,"Delete a queued job before it starts");
            peer.HoldTail=false;
            peer.Content="verified test bytes"u8.ToArray();
            manager.Add(batch(),"Finished",[file("remove"),file("keep"),file("changed")]);
            manager.Tick();await Wait(manager);
            var done=manager.List();
            var files=done.Select(t=>Path.Combine(manager.Folder(t),t.Name)).ToArray();
            Expect(done.All(t=>t.State=="Complete"),"Completed files ready for removal");
            File.WriteAllText(files[2],"modified");
            await Reject(()=>manager.RemoveAsync([done[0],done[2]],true),"Refuse a replaced output");
            Expect(!File.Exists(files[0]) && File.Exists(files[1]) && File.ReadAllText(files[2])=="modified" &&
                manager.List().SequenceEqual(done.Skip(1)) && !done[2].Removing,"Keep failed rows retryable, delete only successful selections");
            await manager.RemoveAsync(manager.List(),false);
            Expect(File.Exists(files[1]) && File.Exists(files[2]),"Remove from list leaves completed files intact");
            manager.Add(batch(),"Locked",[file("lock")]);
            var locked=manager.List().Single();
            manager.Control(locked.Id,"cancel");
            var lockedDir=Directory.CreateDirectory(manager.Folder(locked)).FullName;
            var stage=Path.Combine(lockedDir,".fg-"+locked.Id+".0");
            using(var handle=new FileStream(stage,FileMode.Create,FileAccess.Write,FileShare.None))
                await Reject(()=>manager.RemoveAsync([locked],true),"Surface locked file failures");
            await manager.RemoveAsync([locked],true);
            Expect(!Directory.Exists(lockedDir),"Retry after lock release removes empty folder");
            var external=Path.Combine(root,"original.torrent");
            File.WriteAllBytes(external,metadata);
            manager.ImportTorrent(external);
            manager.Tick();await Wait(manager);
            var tor=manager.List().Single();
            tor.ReviewedHash=tor.Hash;
            var torrentDir=Directory.CreateDirectory(Path.Combine(manager.Folder(tor),tor.TorrentDirectory)).FullName;
            File.WriteAllText(Path.Combine(torrentDir,"demo.bin.!mt"),"ab");
            File.WriteAllText(Path.Combine(torrentDir,"other.txt"),"keep");
            await manager.RemoveAsync([tor],true);
            Expect(File.Exists(external) && File.Exists(Path.Combine(torrentDir,"other.txt")) &&
                !File.Exists(Path.Combine(torrentDir,"demo.bin.!mt")) && !File.Exists(Path.Combine(db,"metadata",tor.Id+".torrent")),
                "Torrent cleanup only touches reviewed members and metadata cache");
        }
        using var restored=new Manager(db,folder,new Peer());
        Expect(restored.List().Length==0,"Deleted selections stay gone after restart");
    }
}
#endif
