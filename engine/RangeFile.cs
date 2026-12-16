using Microsoft.Win32.SafeHandles;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Korvi;

// File length cannot tell us which ranges survived a crash. Only trust bytes
// recorded after a successful disk flush for this exact representation.
sealed class RangeFile : IDisposable
{
    readonly SafeFileHandle handle;
    readonly string map;
    readonly string identity;
    readonly long[] written;
    long checkpoint=Stopwatch.GetTimestamp();
    int saving;
    sealed record Snapshot(long[] Written,string Checksum);

    public RangeFile(string path,Transfer item,long[] bounds,bool resume){
        map=path+".ranges";
        identity=$"{item.Id}|{item.Validator}|{item.Size}|{item.FirstPartSize}|{item.PartCount}|";
        written=new long[item.PartCount];
        bool valid=resume && File.Exists(path) && new FileInfo(path).Length==item.Size && Restore(bounds);
        if(!valid)ClearMap(path);
        handle=File.OpenHandle(path,valid?FileMode.Open:FileMode.Create,FileAccess.ReadWrite,FileShare.Read,
            FileOptions.Asynchronous|FileOptions.RandomAccess);
        try{
            if(!valid)RandomAccess.SetLength(handle,item.Size);
        }catch{handle.Dispose();throw;}
    }
    string Checksum(long[] offsets)=>Convert.ToHexString(SHA256.HashData(
        Encoding.UTF8.GetBytes(identity+string.Join(",",offsets))));
    bool Restore(long[] bounds){
        if(!File.Exists(map) || new FileInfo(map).Length>2048)return false;
        try{
            var saved=JsonSerializer.Deserialize<Snapshot>(File.ReadAllBytes(map));
            if(saved?.Written==null || saved.Written.Length!=written.Length || saved.Checksum!=Checksum(saved.Written))
                return false;
            for(int i=0;i<written.Length;i++)
                if(saved.Written[i]<0 || saved.Written[i]>bounds[i+1]-bounds[i])return false;
            saved.Written.CopyTo(written,0);
            return true;
        }catch(JsonException){return false;}
    }
    public long Saved(int index)=>Interlocked.Read(ref written[index]);

    // Each range has exactly one writer. Other writers can advance during a
    // checkpoint, so capture the offsets before the flush, never after it.
    public async ValueTask Write(int index,long position,ReadOnlyMemory<byte> bytes,CancellationToken ct){
        await RandomAccess.WriteAsync(handle,bytes,position,ct);
        Interlocked.Add(ref written[index],bytes.Length);
        if(Stopwatch.GetElapsedTime(Interlocked.Read(ref checkpoint)).TotalSeconds>=8 &&
            Interlocked.CompareExchange(ref saving,1,0)==0){
            try{Save();}finally{Volatile.Write(ref saving,0);}
        }
    }
    public void Save(){
        var offsets=new long[written.Length];
        for(int i=0;i<offsets.Length;i++)offsets[i]=Saved(i);
        RandomAccess.FlushToDisk(handle);
        File.WriteAllBytes(map+".new",JsonSerializer.SerializeToUtf8Bytes(new Snapshot(offsets,Checksum(offsets))));
        File.Move(map+".new",map,true);
        Interlocked.Exchange(ref checkpoint,Stopwatch.GetTimestamp());
    }
    public void Flush()=>RandomAccess.FlushToDisk(handle);
    public async Task AppendHash(IncrementalHash hash,long start,long end,Memory<byte> buffer,CancellationToken ct){
        while(start<end){
            int n=await RandomAccess.ReadAsync(handle,buffer[..(int)Math.Min(end-start,buffer.Length)],start,ct);
            if(n==0)throw new EndOfStreamException("Incomplete staging file");
            if(start==0)HttpTransfers.CheckContent(buffer.Span[..n]);
            hash.AppendData(buffer.Span[..n]);
            start+=n;
        }
    }
    public static void ClearMap(string path){
        File.Delete(path+".ranges");
        File.Delete(path+".ranges.new");
    }
    public void Dispose()=>handle.Dispose();
}
