#if DEBUG
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Korvi;

static partial class Checks
{
    static async Task CheckSetup(string parent){
        var root=Path.Combine(parent,"Korvi setup é & tests","Korvi");
        var source=Path.Combine(parent,"Korvi-Manager-v1.1-setup (2).exe");
        var folder=Path.Combine(root,"extension");
        var manifest=Path.Combine(folder,"manifest.json");
        var exe=Path.Combine(root,"bin","Korvi.Manager.exe");
        var native=Path.Combine(root,"bin","native.json");
        var saved=Path.Combine(root,"data","library.v2");
        var marker=Path.Combine(folder,"user.txt");
        File.WriteAllText(source,"manager fixture");
        Expect(SetupPackage.IsInstaller(source) && SetupPackage.IsInstaller("Korvi-Manager-v1.1-setup.exe") &&
            !SetupPackage.IsInstaller("Korvi.Manager.exe") && !SetupPackage.IsInstaller("other-setup.exe.txt"),"Installer detects duplicate download filenames");
        int registrations=0;
        SetupPackage.InstallInto(root,source,()=>registrations++);
        Expect(registrations==1 && File.ReadAllText(exe)=="manager fixture","Single EXE installs the manager and registers the host");
        using(var json=JsonDocument.Parse(File.ReadAllBytes(native))){
            var bridge=json.RootElement;
            Expect(bridge.GetProperty("path").GetString()==exe && bridge.GetProperty("name").GetString()==Bridge.Host &&
                bridge.GetProperty("allowed_origins")[0].GetString()==Bridge.Origin,"Installed native manifest targets the installed manager and the pinned extension");
        }
        using(var catalog=JsonDocument.Parse(File.ReadAllBytes(Path.Combine(folder,"release-files.json")))){
            var files=catalog.RootElement.GetProperty("files").EnumerateObject().ToArray();
            Expect(files.Length>20 && files.All(p=>Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(Path.Combine(folder,p.Name))))
                .Equals(p.Value.GetString(),StringComparison.OrdinalIgnoreCase)),"All installed extension files match the embedded catalog");
        }
        var html=File.ReadAllText(Path.Combine(root,SetupBrowser.Chrome.Guide()));
        Expect(html.Contains("&amp;") && html.Contains("Load unpacked") && html.Contains(SetupBrowser.Chrome.Address()) &&
            File.Exists(Path.Combine(root,"LIS-MOI.txt")) && File.Exists(Path.Combine(root,"notices","dotnet.txt")),"Setup includes escaped offline instructions, guides and notices");
        string address="file:///C:/Korvi/Chrome%20setup.html#abc";
        Expect(BrowserSetup.SameAddress("C:/Korvi/Chrome%20setup.html#abc",address) &&
            BrowserSetup.SameAddress("file:///C:/Korvi/Chrome setup.html#abc",address) &&
            !BrowserSetup.SameAddress("C:/Korvi/Chrome%20setup.html#def",address) &&
            !BrowserSetup.SameAddress("https://example.org",address),"Chrome navigation requires the unique setup page URL");

        var ffRoot=Path.Combine(parent,"Firefox install");
        SetupPackage.InstallInto(ffRoot,source,()=>{},SetupBrowser.Firefox);
        string fx=SetupBrowser.Firefox.Selection(ffRoot);
        using(var config=JsonDocument.Parse(File.ReadAllBytes(fx))){
            var m=config.RootElement;
            Expect(m.GetProperty("browser_specific_settings").GetProperty("gecko").GetProperty("id").GetString()==Bridge.FirefoxId &&
                m.GetProperty("background").GetProperty("scripts")[0].GetString()=="src/launch.js" &&
                !m.GetProperty("background").TryGetProperty("service_worker",out _) && !m.TryGetProperty("key",out _),"Firefox event page, version and pinned ID");
        }
        Expect(!File.Exists(Path.Combine(ffRoot,"extension","manifest.json")) && !File.Exists(Path.Combine(ffRoot,"bin","native.json")),
            "Firefox install skips the Chromium files");
        using(var config=JsonDocument.Parse(File.ReadAllBytes(Path.Combine(ffRoot,"bin",Bridge.FirefoxManifest)))){
            var m=config.RootElement;
            Expect(m.GetProperty("allowed_extensions")[0].GetString()==Bridge.FirefoxId &&
                m.GetProperty("path").GetString()==Path.Combine(ffRoot,"bin","Korvi.Manager.exe") &&
                !m.TryGetProperty("allowed_origins",out _),"Firefox native manifest allows only Korvi");
        }
        string hostPath=Path.Combine(Bridge.Root,"bin",Bridge.FirefoxManifest);
        Expect(Bridge.IsFirefoxHost([hostPath,Bridge.FirefoxId]) &&
            !Bridge.IsFirefoxHost([hostPath,"other@example.com"]) && !Bridge.IsFirefoxHost([fx,Bridge.FirefoxId]) &&
            !Bridge.IsFirefoxHost([hostPath]),"Reject foreign Firefox host arguments");
        var firefoxHelp=File.ReadAllText(Path.Combine(ffRoot,SetupBrowser.Firefox.Guide()));
        Expect(firefoxHelp.Contains("Load Temporary Add-on") && firefoxHelp.Contains("manifest.json") &&
            firefoxHelp.Contains("about:debugging#/runtime/this-firefox") && firefoxHelp.Contains("restart"),"Firefox help identifies a temporary add-on");
        var prev=File.ReadAllBytes(fx);
        SetupPackage.InstallInto(ffRoot,source,()=>{},SetupBrowser.Opera);
        string operaPath=SetupBrowser.Opera.Selection(ffRoot);
        Expect(Directory.Exists(operaPath) && File.Exists(Path.Combine(operaPath,"manifest.json")) &&
            File.ReadAllBytes(fx).AsSpan().SequenceEqual(prev),"Opera and Firefox have separate folders");
        var operaHelp=File.ReadAllText(Path.Combine(ffRoot,SetupBrowser.Opera.Guide()));
        Expect(operaHelp.Contains("opera://extensions/") && operaHelp.Contains("Load unpacked") &&
            !operaHelp.Contains("Ctrl+Shift+E") && !operaHelp.Contains("chrome://"),"Opera guide explains the address fallback without requiring a shortcut");
        string operaExe=Path.Combine(parent,"Opera GX","opera.exe");
        var launches=new List<System.Diagnostics.ProcessStartInfo>();
        Expect(!await BrowserSetup.Launch(SetupBrowser.Opera,root,operaExe,default,info=>{
            launches.Add(info);return false;
        }),"Missing Opera process leaves manual instructions available");
        var info=launches.Single();
        var guideUrl=new Uri(info.ArgumentList.Last());
        Expect(info.FileName==operaExe && !info.UseShellExecute && info.ArgumentList.Count==2 &&
            info.ArgumentList[0]=="--new-window" && guideUrl.IsFile && Guid.TryParseExact(guideUrl.Fragment[1..],"N",out _) &&
            guideUrl.LocalPath==Path.Combine(root,"Opera setup.html"),"Start Opera GX in its own window with a unique local URL");
        using var closed=new CancellationTokenSource();
        await Reject(()=>BrowserSetup.Launch(SetupBrowser.Opera,root,operaExe,closed.Token,info=>{
            launches.Add(info);closed.Cancel();return true;
        }),"Closing the installer during Opera startup stops navigation");
        var retryUrl=launches.Last().ArgumentList.Last();
        Expect(BrowserSetup.SameAddress(Uri.UnescapeDataString(retryUrl),retryUrl) &&
            !BrowserSetup.SameAddress(guideUrl.AbsoluteUri,retryUrl) &&
            !BrowserSetup.SameAddress(retryUrl+"x",retryUrl),"Never navigate a previous or edited Opera guide");
        Expect(BrowserSetup.IsOperaExtensions(SetupBrowser.Opera.Address()) && BrowserSetup.IsOperaExtensions("chrome://extensions") &&
            BrowserSetup.IsOperaExtensions("chrome://extensions/") && BrowserSetup.IsOperaExtensions("opera://extensions"),
            "Recognize Opera’s committed Extensions address in both display formats");
        Expect(!BrowserSetup.IsOperaExtensions(null) && !BrowserSetup.IsOperaExtensions(retryUrl) &&
            !BrowserSetup.IsOperaExtensions("https://extensions/") && !BrowserSetup.IsOperaExtensions("opera://extensions.example.org/") &&
            !BrowserSetup.IsOperaExtensions("chrome://extensions/other"),"Reject guide pages, lookalike addresses and unrelated tabs");
        await Reject(()=>BrowserSetup.Launch(SetupBrowser.Opera,root,operaExe,new CancellationToken(true),
            info=>{launches.Add(info);return true;}),"Cancelled setup prevents opening Opera");
        Expect(launches.Count==2,"Cancelled launch created no additional browser window");
        const string recovery="Reopen the installer.";
        Expect(Program.ErrorText(new Exception(" \t"),recovery).Contains(recovery) &&
            Program.ErrorText(new Exception("\0"),recovery).Contains("0x") &&
            Program.ErrorText(new IOException("Check the folder"),recovery)=="Check the folder",
            "Empty errors have a readable fallback and a diagnostic code");
        Expect(Bridge.Registrations(SetupBrowser.Opera).SequenceEqual([@"Software\Google\Chrome"]) &&
            Bridge.Registrations(SetupBrowser.Firefox).SequenceEqual([@"Software\Mozilla"]),"Browser-specific native registration");
        SetupPackage.InstallInto(ffRoot,source,()=>{},SetupBrowser.Firefox);
        Expect(File.Exists(Path.Combine(operaPath,"manifest.json")) && File.Exists(Path.Combine(ffRoot,"bin","native.json")) &&
            File.Exists(fx),"Returning to Firefox preserves Chromium setup");

        Directory.CreateDirectory(Path.GetDirectoryName(saved)!);
        File.WriteAllText(saved,"user settings and queue");
        File.WriteAllText(marker,"custom");
        string worker=Path.Combine(folder,"src","launch.js");
        File.Delete(worker);
        File.WriteAllText(Path.Combine(folder,"index.html"),"damaged");
        SetupPackage.InstallInto(root,source,()=>registrations++);
        Expect(File.Exists(worker) && File.ReadAllText(Path.Combine(folder,"index.html"))!="damaged" &&
            File.ReadAllText(saved)=="user settings and queue" && File.ReadAllText(marker)=="custom",
            "Repeat setup repairs files and preserves the library and unrelated files");
        var before=File.GetLastWriteTimeUtc(worker);
        SetupPackage.InstallInto(root,source,()=>registrations++);
        Expect(File.GetLastWriteTimeUtc(worker)==before && registrations==3,"Identical installation refreshes registration without rewriting extension files");
        File.WriteAllText(source,"replacement");
        File.WriteAllText(worker,"original");
        await Reject(()=>Task.Run(()=>SetupPackage.InstallInto(root,source,()=>throw new IOException("registration failed"))),
            "Setup propagates host registration errors");
        Expect(File.ReadAllText(exe)=="manager fixture" && File.ReadAllText(worker)=="original" &&
            File.ReadAllText(saved)=="user settings and queue" && !Directory.EnumerateDirectories(root,".setup-*").Any(),
            "Failed setup rolls back both products and removes staging");
        using(var locked=new FileStream(exe,FileMode.Open,FileAccess.Read,FileShare.Read)){
            await Reject(()=>Task.Run(()=>SetupPackage.InstallInto(root,source,()=>registrations++)),"Locked manager blocks upgrade");
        }
        Expect(File.ReadAllText(worker)=="original" && registrations==3,"Locked upgrade leaves extension untouched");
        var current=System.Text.Json.Nodes.JsonNode.Parse(File.ReadAllText(manifest))!;
        current["version"]="99.0";
        File.WriteAllText(manifest,current.ToJsonString());
        await Reject(()=>Task.Run(()=>SetupPackage.InstallInto(root,source,()=>registrations++)),"Setup does not downgrade a newer extension");

        using var embedded=typeof(SetupPackage).Assembly.GetManifestResourceStream("Korvi.Setup.zip")!;
        var payload=SetupPackage.Read(embedded);
        async Task Refuse(string name,byte[] value,string reason){
            using var stream=new MemoryStream();
            using(var archive=new ZipArchive(stream,ZipArchiveMode.Create,true)){
                foreach(var (key,data) in payload.Where(kv=>kv.Key!=name).Append(new KeyValuePair<string,byte[]>(name,value))){
                    using var output=archive.CreateEntry(key).Open();output.Write(data);
                }
            }
            stream.Position=0;
            await Reject(()=>Task.Run(()=>SetupPackage.Read(stream)),reason);
        }
        await Refuse("extension/../other",[],"No traversal from embedded ZIP");
        await Refuse("extension/src/launch.js",Encoding.UTF8.GetBytes("edited"),"No mismatched extension script");
        await Refuse("firefox/src/launch.js",Encoding.UTF8.GetBytes("changed"),"Reject damaged Firefox script");
        await Refuse("extension/unlisted.js",[],"No unlisted extension file");
        await Refuse("data/library.v2",[],"Package cannot target the library");
    }
}
#endif
