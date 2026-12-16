using SharpCompress.Archives;
using SharpCompress.Readers;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace Korvi;

static class Archives
{
    internal const string OnlinePassword="online-fix.me";
    public static bool IsFirst(string name)=> Regex.IsMatch(name,@"\.(rar|zip|7z)$",RegexOptions.IgnoreCase)
        && !Regex.IsMatch(name,@"\.part(?!0*1\.)\d+\.rar$",RegexOptions.IgnoreCase);

    public static Task Extract(string file,string output,CancellationToken ct)=>
        Unpack([new FileInfo(file)],output,false,ct);

    // The CLI can only print to a pipe. The manager validates member paths and
    // owns every write. Never search PATH, the game folder or a shell for a tool.
    internal static string Unrar=>Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
        "WinRAR","UnRAR.exe");
    static Process PrintRar(string archive){
        var info=new ProcessStartInfo(Unrar){
            UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardInput=true,
            RedirectStandardError=true,WorkingDirectory=Path.GetDirectoryName(Unrar)!
        };
        foreach(var arg in new[]{"p","-cfg-","-inul","-c-","-y","-p"+OnlinePassword,"--",archive})
            info.ArgumentList.Add(arg);
        var process=Process.Start(info)??throw new IOException("Cannot start UnRAR");
        process.StandardInput.Close();
        return process;
    }

    internal static async Task Unpack(FileInfo[] files,string output,bool online,CancellationToken ct,
        Dictionary<string,byte[]>? digests=null){
        ct.ThrowIfCancellationRequested();
        if(Path.Exists(output))throw new InvalidDataException("Extraction directory already exists");
        string staging=output+".partial-"+Guid.NewGuid().ToString("N");
        DownloadFolders.EnsureRoot(staging);
        try{
            bool sfx=online && files[0].Extension.Equals(".exe",StringComparison.OrdinalIgnoreCase);
            var options=new ReaderOptions{Password=online?OnlinePassword:null,LookForHeader=sfx};
            using var archive=online?ArchiveFactory.OpenArchive(files,options):ArchiveFactory.OpenArchive(files[0],options);
            bool rar=archive.Type==SharpCompress.Common.ArchiveType.Rar;
            if(sfx && !rar)throw new InvalidDataException("Unsupported self-extracting volume");
            // Finish reading the directory before opening any entry. Opening a
            // multipart stream while reading the next header can move its cursor.
            var manifest=archive.Entries.Take(100001).ToArray();
            if(manifest.Length is 0 or >100000 || !manifest.Any(e=>!e.IsDirectory))
                throw new InvalidDataException("Invalid archive directory");
            var budget=Math.Min(500L<<30,Math.Max(0,new DriveInfo(Path.GetPathRoot(staging)!).AvailableFreeSpace-(1L<<30)));
            var members=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach(var entry in manifest){
                Guard.PathParts(entry.Key??throw new InvalidDataException("Unnamed member"));
                if(entry.LinkTarget!=null || entry.IsEncrypted && !online || !entry.IsComplete ||
                    (entry.Attrib.GetValueOrDefault() & (int)FileAttributes.ReparsePoint)!=0 ||
                    entry.Size<0 || (budget-=entry.Size)<0 ||
                    !members.Add(entry.Key.Replace('/','\\').TrimEnd('\\')))
                    throw new InvalidDataException("Unsafe, incomplete or oversized archive");
            }
            bool pipe=online && rar && File.Exists(Unrar);
            // SharpCompress 0.50 can return the correct length but incorrect
            // bytes at an encrypted split boundary. Never silently fall back.
            if(!pipe && online && rar && files.Length>1 && manifest.Any(e=>e.IsEncrypted))
                throw new InvalidOperationException("Install WinRAR to unpack encrypted multipart RAR files.");
            using var reader=!pipe && (archive.IsSolid || archive.Type==SharpCompress.Common.ArchiveType.SevenZip)
                ? archive.ExtractAllEntries():null;
            using var process=pipe?PrintRar(files[0].FullName):null;
            var errors=process?.StandardError.ReadToEndAsync(ct);
            try{
                var buffer=new byte[131072];
                foreach(var member in manifest){
                    ct.ThrowIfCancellationRequested();
                    if(reader!=null && (!reader.MoveToNextEntry() || reader.Entry?.Key!=member.Key))
                        throw new InvalidDataException("Changed archive directory");
                    string path=Path.GetFullPath(Path.Combine(staging,member.Key!));
                    if(!path.StartsWith(staging+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException("Unsafe archive path");
                    if(member.IsDirectory){Guard.SafeDirectory(path);continue;}
                    Guard.SafeDirectory(Path.GetDirectoryName(path)!);
                    using var entry=pipe?null:reader!=null?reader.OpenEntryStream():member.OpenEntryStream();
                    var input=entry??process!.StandardOutput.BaseStream;
                    // Only repair files need a read-back after the merge. Capture the
                    // original digest before a file can disappear from the staging tree.
                    using var digest=digests==null?null:IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
                    await using(var dest=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None,131072,true)){
                        long left=member.Size;
                        while(left>0){
                            int n=await input.ReadAsync(buffer.AsMemory(0,(int)Math.Min(buffer.Length,left)),ct);
                            if(n==0)throw new InvalidDataException("Incomplete entry");
                            digest?.AppendData(buffer,0,n);
                            await dest.WriteAsync(buffer.AsMemory(0,n),ct);
                            left-=n;
                        }
                        if(!pipe && await input.ReadAsync(buffer.AsMemory(0,1),ct)!=0)
                            throw new InvalidDataException("Oversized entry");
                    }
                    Guard.Mark(path);
                    digests?.Add(Path.GetRelativePath(staging,path),digest!.GetHashAndReset());
                }
                if(process!=null){
                    if(await process.StandardOutput.BaseStream.ReadAsync(buffer.AsMemory(0,1),ct)!=0)
                        throw new InvalidDataException("Unexpected RAR data");
                    await process.WaitForExitAsync(ct);
                    await errors!;
                    if(process.ExitCode!=0)throw new InvalidDataException("RAR integrity check failed");
                }
            }finally{
                if(process!=null && !process.HasExited)process.Kill();
            }
            ct.ThrowIfCancellationRequested();
            Directory.Move(staging,output);
        } finally {
            CleanStage(staging);
        }
    }

    internal static void CleanStage(string staging){
        if(Directory.Exists(staging) && (File.GetAttributes(staging)&FileAttributes.ReparsePoint)==0)
            Directory.Delete(staging,true);
    }
}
