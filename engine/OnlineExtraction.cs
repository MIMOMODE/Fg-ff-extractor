using MonoTorrent;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace Korvi;

sealed partial class Manager
{
    // Only the files belonging to this transfer may be inputs. Never discover
    // a "fix" from unrelated archives already present on the user's disk.
    FileInfo[] OnlineFiles(Transfer t){
        string root=Folder(t);
        if(!PlainFolder(root))throw new IOException("Missing game folder");
        FileInfo InputFile(string path,long length){
            if(!PlainFolder(Path.GetDirectoryName(path)!) || !Present(path) || new FileInfo(path).Length!=length)
                throw new InvalidDataException("Missing or modified volume");
            return new FileInfo(path);
        }
        if(!t.Torrent){
            var group=List().Where(x=>x.Batch==t.Batch).ToArray();
            if(group.Any(x=>x.Torrent || !x.FromOnlineFix || x.State is not ("Complete" or "Extracting")))
                throw new InvalidDataException("Mixed archive sources");
            return group.Select(x=>InputFile(Path.Combine(root,Guard.FileName(x.Name)),x.Size)).ToArray();
        }
        var path=torrents.PathFor(t);
        if(t.ReviewedHash==null || !Present(path) || new FileInfo(path).Length>8*1024*1024)
            throw new InvalidDataException("Missing torrent manifest");
        var torrent=Torrent.Load(File.ReadAllBytes(path));
        Torrents.Identity(torrent,t.ReviewedHash,t);
        Torrents.CheckAutomaticContent(torrent,t);
        root=Path.Combine(root,t.TorrentDirectory);
        if(torrent.Files.Count>1)root=Path.Combine(root,torrent.Name);
        return torrent.Files.Select(f=>InputFile(Path.Combine(root,f.Path),f.Length)).ToArray();
    }
}

sealed class RepairCheckException(Exception? cause=null)
    : IOException("Repair missing, blocked or changed. Check Windows Security.",cause);

static class OnlineExtraction
{
    const RegexOptions Ignore=RegexOptions.IgnoreCase|RegexOptions.CultureInvariant;
    static readonly Regex Part=new(@"^(?<stem>.+)\.part(?<number>\d{1,5})\.(?<type>rar|exe)$",Ignore);
    static readonly Regex Repair=new(@"(?:^|[ ._-])fix[ ._-]+repair(?:[ ._-]|$)",Ignore);
    static string Key(string name)=>Regex.Replace(name.Normalize().ToLowerInvariant(),@"[^\p{L}\p{N}]","");
    static bool IsRepair(FileInfo f)=>Repair.IsMatch(f.Name) || Key(f.Directory!.Name)=="fixrepair";

    static FileInfo[] Volumes(FileInfo[] files){
        var all=files.Select(f=>(File:f,Part:Part.Match(f.Name))).ToArray();
        if(all.Length==1 && !all[0].Part.Success && Archives.IsFirst(files[0].Name))return files;
        if(all.Length==0 || all.Any(x=>!x.Part.Success))throw new InvalidDataException("Ambiguous game archives");
        var first=all[0];
        var ordered=all.OrderBy(x=>int.Parse(x.Part.Groups["number"].Value)).ToArray();
        for(int i=0;i<ordered.Length;i++){
            var (file,match)=ordered[i];
            if(!file.DirectoryName!.Equals(first.File.DirectoryName,StringComparison.OrdinalIgnoreCase) ||
                !match.Groups["stem"].Value.Equals(first.Part.Groups["stem"].Value,StringComparison.OrdinalIgnoreCase) ||
                int.Parse(match.Groups["number"].Value)!=i+1 ||
                i>0 && file.Extension.Equals(".exe",StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("Incomplete archive set");
        }
        return ordered.Select(x=>x.File).ToArray();
    }

    static DirectoryInfo ContentRoot(string path,string game,bool repair){
        var root=new DirectoryInfo(path);
        var children=root.GetDirectories();
        if(children.Length!=1)return root;
        var child=children[0];
        string name=Key(child.Name);
        if(name==game || name==game+"ofme" || repair && Repair.IsMatch(child.Name))return child;
        // A game is often wrapped once. A repair containing only Binaries/
        // or Data/ must retain that relative path.
        if(!repair && !root.GetFiles().Any(f=>!Regex.IsMatch(f.Extension,@"^\.(txt|pdf|nfo)$",Ignore)) &&
            name is not ("data" or "bin" or "binaries" or "content" or "engine"))return child;
        return root;
    }

    // Move only manifest entries. Enumerating the folder would silently omit
    // a repair removed between decompression and the merge.
    internal static async Task ApplyRepair(string patchDir,string baseDir,string game,
        IReadOnlyDictionary<string,byte[]> digests,CancellationToken ct){
        try{
            if(digests.Count==0)throw new RepairCheckException();
            var dest=ContentRoot(baseDir,game,false);
            var source=ContentRoot(patchDir,game,true);
            var targets=new Dictionary<string,byte[]>(StringComparer.OrdinalIgnoreCase);
            foreach(var (member,expected) in digests){
                ct.ThrowIfCancellationRequested();
                Guard.PathParts(member);
                string file=Path.Combine(patchDir,member);
                string relative=Path.GetRelativePath(source.FullName,file);
                Guard.PathParts(relative);
                string target=Path.Combine(dest.FullName,relative);
                if(!targets.TryAdd(target,expected))throw new RepairCheckException();
                DownloadFolders.EnsureRoot(Path.GetDirectoryName(target)!);
                if((File.GetAttributes(file)&FileAttributes.ReparsePoint)!=0)throw new RepairCheckException();
                File.Move(file,target,true);
            }
            // Reopen the resulting files normally while still in private staging.
            // A failed read must stop publication, never restore a quarantined file.
            foreach(var (target,expected) in targets){
                ct.ThrowIfCancellationRequested();
                if((File.GetAttributes(target)&FileAttributes.ReparsePoint)!=0)throw new RepairCheckException();
                await using var stream=new FileStream(target,FileMode.Open,FileAccess.Read,FileShare.Read,
                    65536,FileOptions.Asynchronous|FileOptions.SequentialScan);
                byte[] actual=await SHA256.HashDataAsync(stream,ct);
                if(!actual.AsSpan().SequenceEqual(expected))throw new RepairCheckException();
            }
        }catch(RepairCheckException){throw;}
        catch(Exception error) when(error is IOException or UnauthorizedAccessException or InvalidDataException){
            throw new RepairCheckException(error);
        }
    }

    internal static async Task<string> Extract(FileInfo[] inputs,string folder,CancellationToken ct){
        string output=Path.Combine(folder,"Game");
        if(Path.Exists(output))throw new InvalidOperationException("Game folder already exists. Move it before retrying.");
        var archives=inputs.Where(f=>Regex.IsMatch(f.Name,@"\.(rar|zip|7z)$|\.part0*1\.exe$",Ignore)).ToArray();
        var repair=archives.Where(IsRepair).ToArray();
        var main=archives.Where(f=>!IsRepair(f)).ToArray();
        // Some shared clients also contain a separate launcher ZIP. A numbered
        // client set always wins. Read its SFX as data only, never launch it.
        if(main.Any(f=>Part.IsMatch(f.Name)))main=main.Where(f=>Part.IsMatch(f.Name)).ToArray();
        var volumes=Volumes(main);
        string stem=Regex.Split(volumes[0].Name,@"[ ._-](?:v\d|build[ ._-]?\d|ofme\b|part\d)|\.(?:rar|zip|7z)$",Ignore)[0];
        string game=Key(stem);
        if(repair.Length>0){
            foreach(var file in repair){
                var prefix=Key(Repair.Split(Path.GetFileNameWithoutExtension(file.Name))[0]);
                if(prefix.Length!=0 && prefix!=game && prefix!="fix")
                    throw new InvalidDataException("Repair belongs to a different game");
            }
            repair=Volumes(repair);
        }
        var staging=Path.Combine(folder,".fg-unpack-"+Guid.NewGuid().ToString("N"));
        DownloadFolders.EnsureRoot(staging);
        try{
            string baseDir=Path.Combine(staging,"base"),patchDir=Path.Combine(staging,"repair");
            await Archives.Unpack(volumes,baseDir,true,ct);
            if(repair.Length>0){
                var digests=new Dictionary<string,byte[]>(StringComparer.OrdinalIgnoreCase);
                await Archives.Unpack(repair,patchDir,true,ct,digests);
                await ApplyRepair(patchDir,baseDir,game,digests,ct);
            }
            ct.ThrowIfCancellationRequested();
            Directory.Move(baseDir,output);
            return repair.Length==0?"Game extracted":"Fix Repair applied";
        }finally{Archives.CleanStage(staging);}
    }
}
