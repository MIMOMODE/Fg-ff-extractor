#if DEBUG
using System.Net;
using System.Net.Http.Headers;
namespace Korvi;

static partial class Checks
{
    // No large in-memory payload is needed to prove the range planner and
    // simultaneous requests. Hold all response bodies until the test cancels.
    sealed class RangeProbe(int expected) : HttpMessageHandler
    {
        public readonly TaskCompletionSource Ready=new(TaskCreationOptions.RunContinuationsAsynchronously);
        public readonly List<(long Start,long End)> Ranges=[];
        sealed class WaitingStream : MemoryStream
        {
            public override async ValueTask<int> ReadAsync(Memory<byte> buffer,CancellationToken ct=default){
                await Task.Delay(Timeout.Infinite,ct);
                return 0;
            }
        }
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken token){
            const long total=512L<<20;
            var range=request.Headers.Range!.Ranges.Single();
            long start=range.From!.Value,end=range.To??total-1;
            var res=new HttpResponseMessage(HttpStatusCode.PartialContent){Content=new StreamContent(new WaitingStream())};
            res.Headers.ETag=new EntityTagHeaderValue("\"same\"");
            res.Content.Headers.ContentRange=new ContentRangeHeaderValue(start,end,total);
            lock(Ranges){
                Ranges.Add((start,end));
                if(Ranges.Count==expected)Ready.TrySetResult();
            }
            return Task.FromResult(res);
        }
    }

    static async Task SpeedTests(string root){
        foreach(var (mode,count,peers) in new[]{(DownloadMode.FullSpeed,16,160),(DownloadMode.Balanced,4,60),(DownloadMode.Gaming,1,16)}){
            var options=new Options{Mode=mode};
            var limits=Torrents.Connections(mode);
            Expect(limits.PerFile==peers && limits.Global>=peers && limits.Connecting<=peers,mode+" torrent connection limits");
            using var probe=new RangeProbe(count);
            using var http=new HttpTransfers(()=>0,probe);
            using var stop=new CancellationTokenSource(TimeSpan.FromSeconds(10));
            var item=new Transfer{Name="range-test.bin",Sources=["https://example.test/ranges"]};
            string path=Path.Combine(root,mode+"-stream-probe");
            Directory.CreateDirectory(path);
            var work=http.Fetch(item,path,options.Streams,stop.Token,mode==DownloadMode.FullSpeed);
            await probe.Ready.Task.WaitAsync(stop.Token);
            (long Start,long End)[] spans;
            lock(probe.Ranges)spans=probe.Ranges.OrderBy(x=>x.Start).ToArray();
            Expect(item.Streams==count && spans.Length==count,mode+" starts "+count+" simultaneous file streams");
            Expect(spans[0].Start==0 && spans[^1].End==(512L<<20)-1 &&
                spans.Skip(1).Select((span,i)=>spans[i].End+1==span.Start).All(ok=>ok),
                mode+" ranges have no gaps or overlaps");
            stop.Cancel();
            try{await work;throw new Exception("Missed cancellation");}catch(OperationCanceledException){}
            Expect(item.Streams==0 && item.Bytes==0 && !File.Exists(Path.Combine(path,item.Name)),
                mode+" cancellation closes all streams and leaves no finished file");
            foreach(var f in Directory.GetFiles(path,".fg-"+item.Id+".*"))File.Delete(f);
        }
        Expect(Format.Eta(1200,200,0)=="—" && Format.Eta(1200,200,100)=="00:00:10","ETA handles an idle speed sample");
    }
}
#endif
