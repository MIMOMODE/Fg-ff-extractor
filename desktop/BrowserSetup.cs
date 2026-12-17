using Accessibility;
using Microsoft.Win32;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace Korvi;

internal enum SetupBrowser { Chrome, Opera, Firefox }

internal static class BrowserSetup
{
    const string Caption="Korvi setup";
    public static string Address(this SetupBrowser browser)=>browser switch{
        SetupBrowser.Chrome=>"chrome://extensions/",
        SetupBrowser.Opera=>"opera://extensions/",
        SetupBrowser.Firefox=>"about:debugging#/runtime/this-firefox",
        _=>throw new ArgumentOutOfRangeException(nameof(browser))
    };
    public static string Folder(this SetupBrowser browser)=>browser==SetupBrowser.Firefox?"firefox":"extension";
    public static string Selection(this SetupBrowser browser,string root){
        var path=Path.Combine(root,browser.Folder());
        return browser==SetupBrowser.Firefox?Path.Combine(path,"manifest.json"):path;
    }
    public static string Guide(this SetupBrowser browser)=>browser+" setup.html";
    public static string[] Steps(this SetupBrowser browser)=>browser==SetupBrowser.Firefox
        ? ["In Firefox, open This Firefox under about:debugging.",
           "Click Load Temporary Add-on… and paste this file path.",
           "Click Open. Repeat after restarting Firefox."]
        : [browser==SetupBrowser.Opera?"In Opera, press Ctrl+Shift+E. Turn on Developer mode.":"In Chrome, turn on Developer mode at the top right.",
           "Click Load unpacked. Paste this path in the folder picker.",
           "Click Select Folder. Keep the folder in place."];
    public static string Note(this SetupBrowser browser)=>browser==SetupBrowser.Firefox
        ? "The files stay here. Firefox unloads the temporary add-on on restart."
        : "Already loaded from this folder? Click Reload on the Korvi card.";

    internal static byte[] GuideContent(SetupBrowser browser,string root){
        var steps=browser.Steps();
        var intro=browser==SetupBrowser.Opera?"Keep this tab open so you can copy the folder path below.":
            $"Enter <code>{browser.Address()}</code> in the address bar.";
        return Encoding.UTF8.GetBytes($$"""
        <!doctype html><html lang="en"><meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>{{Caption}}</title>
        <style>
          body{background:#101118;color:#f4f5fc;font:17px/1.6 "Segoe UI",sans-serif;margin:0}
          main{max-width:640px;margin:10vh auto;padding:32px}h1{letter-spacing:-1px;line-height:1.2}
          li{padding:.45rem}li::marker,b{color:#b4a2ff}p{color:#b4b7ca}
          code{background:#242734;border-radius:6px;padding:.25rem .5rem;user-select:all;overflow-wrap:anywhere}
          pre{white-space:pre-wrap;line-height:2}
        </style><main><b>Korvi Manager installed</b><h1>Add Korvi to {{browser}}</h1>
        <p>{{intro}}</p>
        <ol><li>{{steps[0]}}</li><li>{{steps[1]}}
        <pre><code>{{System.Net.WebUtility.HtmlEncode(browser.Selection(root))}}</code></pre></li>
        <li>{{steps[2]}}</li></ol>
        <p>{{browser.Note()}}</p>
        {{(browser==SetupBrowser.Opera?"<p>If the shortcut does not work, enter <code>opera://extensions/</code> in the address bar.</p>":"")}}
        <p>In Korvi, choose Settings → Open Korvi Manager to check the connection.</p></main></html>
        """);
    }

    internal static string? Find(SetupBrowser target){
        var paths=new List<string?>();
        string exe=target switch{
            SetupBrowser.Chrome=>"chrome.exe", SetupBrowser.Opera=>"opera.exe", SetupBrowser.Firefox=>"firefox.exe",
            _=>throw new ArgumentOutOfRangeException(nameof(target))
        };
        foreach(string hive in new[]{"HKEY_CURRENT_USER","HKEY_LOCAL_MACHINE"}){
            try{paths.Add((Registry.GetValue(hive+@"\Software\Microsoft\Windows\CurrentVersion\App Paths\"+exe,"",null) as string)?.Trim('"'));}
            catch(System.Security.SecurityException){}catch(UnauthorizedAccessException){}
        }
        string[] folders=target switch {
            SetupBrowser.Chrome=>[@"Google\Chrome\Application"],
            SetupBrowser.Opera=>[@"Programs\Opera",@"Programs\Opera GX","Opera","Opera GX"],
            _=>["Mozilla Firefox",@"Programs\Mozilla Firefox"]
        };
        foreach(string variable in new[]{"LOCALAPPDATA","ProgramFiles","ProgramFiles(x86)"})
            if(Environment.GetEnvironmentVariable(variable) is string folder)
                foreach(var subfolder in folders)paths.Add(Path.Combine(folder,subfolder,exe));
        return paths.FirstOrDefault(p=>p!=null && Path.IsPathFullyQualified(p) && !p.StartsWith(@"\\") &&
            Path.GetFileName(p).Equals(exe,StringComparison.OrdinalIgnoreCase) && File.Exists(p));
    }

    internal static Task<bool> Open(SetupBrowser target,string root,CancellationToken token){
        token.ThrowIfCancellationRequested();
        var executable=Find(target);
        if(executable==null)return Task.FromResult(false);
        return Launch(target,root,executable,token,start=>{
            using var process=Process.Start(start);
            return process!=null;
        });
    }

    internal static Task<bool> Launch(SetupBrowser target,string root,string executable,CancellationToken token,
            Func<ProcessStartInfo,bool> startBrowser){
        token.ThrowIfCancellationRequested();
        var start=new ProcessStartInfo(executable){UseShellExecute=false};
        if(target==SetupBrowser.Firefox){
            start.ArgumentList.Add("-new-window");
            start.ArgumentList.Add(target.Address());
            return Task.FromResult(startBrowser(start));
        }
        var guide=new Uri(Path.Combine(root,target.Guide())).AbsoluteUri;
        start.ArgumentList.Add("--new-window");
        if(target==SetupBrowser.Opera){
            // Opera GX can replace its startup window. Open the local guide directly and
            // let the user press Ctrl+Shift+E, without inspecting or focusing browser UI.
            start.ArgumentList.Add(guide);
            return Task.FromResult(startBrowser(start));
        }
        if(target!=SetupBrowser.Chrome)throw new ArgumentOutOfRangeException(nameof(target));
        string url=guide+"#"+Guid.NewGuid().ToString("N");
        start.ArgumentList.Add(url);
        if(!startBrowser(start))return Task.FromResult(false);
        return NavigateChromeGuide(executable,url,token);
    }

    static async Task<bool> NavigateChromeGuide(string executable,string url,CancellationToken token){
        var address=SetupBrowser.Chrome.Address();
        for(int attempt=0;attempt<24;attempt++){
            await Task.Delay(250,token).ConfigureAwait(false);
            var window=GetForegroundWindow();
            if(window==IntPtr.Zero || !IsGuideWindow(window,executable))continue;
            try{
                var guid=typeof(IAccessible).GUID;
                if(AccessibleObjectFromWindow(window,0xfffffffc,ref guid,out var rootElement)!=0 || rootElement==null)continue;
                var bar=AddressBar(rootElement,url,0);
                if(bar==null)continue;
                token.ThrowIfCancellationRequested();
                if(!IsGuideWindow(window,executable))return false;
                bar.accSelect(1,0);
                if(!SameAddress(bar.get_accValue(0),url) || GetForegroundWindow()!=window ||
                   (Convert.ToInt32(bar.get_accState(0))&4)==0)return false;
                bar.set_accValue(0,address);
                await Task.Delay(100,token).ConfigureAwait(false);
                if(!IsGuideWindow(window,executable) || (Convert.ToInt32(bar.get_accState(0))&4)==0 ||
                    bar.get_accValue(0)!=address)return false;
                // Enter goes only to this verified setup window. Never send global keystrokes.
                if(!PostMessage(window,0x100,13,0x001C0001))return false;
                PostMessage(window,0x101,13,unchecked((int)0xC01C0001));
                await Task.Delay(300,token).ConfigureAwait(false);
                return !IsGuideWindow(window,executable);
            }catch(COMException){return false;}
        }
        return false;
    }

    internal static bool SameAddress(string? actual,string expected){
        // The omnibox can hide the file scheme or display decoded non-ASCII characters.
        if(!expected.StartsWith("file:///",StringComparison.Ordinal) || string.IsNullOrEmpty(actual))return false;
        var full=actual.StartsWith("file:///",StringComparison.Ordinal)?actual:"file:///"+actual;
        return Uri.UnescapeDataString(full)==Uri.UnescapeDataString(expected);
    }

    static IAccessible? AddressBar(IAccessible node,string url,int depth){
        if(depth>15)return null;
        int role=Convert.ToInt32(node.get_accRole(0));
        if(role==15)return null; // Never traverse page contents.
        if(role is 42 or 46){
            if(SameAddress(node.get_accValue(0),url))return node;
        }
        int count=Math.Min(80,node.accChildCount);
        if(count<=0)return null;
        object[] children=new object[count];
        if(AccessibleChildren(node,0,count,children,out var received)<0)return null;
        for(int i=0;i<received;i++){
            if(children[i] is not IAccessible child)continue;
            var match=AddressBar(child,url,depth+1);
            if(match!=null)return match;
        }
        return null;
    }

    static bool IsGuideWindow(IntPtr window,string executable){
        var title=new StringBuilder(256);
        if(GetForegroundWindow()!=window || GetWindowText(window,title,title.Capacity)==0 ||
           !title.ToString().StartsWith(Caption,StringComparison.Ordinal))return false;
        GetWindowThreadProcessId(window,out int pid);
        try{
            using var p=Process.GetProcessById(pid);
            return string.Equals(p.MainModule?.FileName,executable,StringComparison.OrdinalIgnoreCase);
        }catch(Exception ex) when(ex is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception){return false;}
    }

    [DllImport("user32.dll")]static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetWindowText(IntPtr h,StringBuilder text,int count);
    [DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll")]static extern bool PostMessage(IntPtr handle,uint msg,int key,int data);
    [DllImport("oleacc.dll")]static extern int AccessibleObjectFromWindow(IntPtr handle,uint objectId,ref Guid iid,[MarshalAs(UnmanagedType.Interface)]out IAccessible? result);
    [DllImport("oleacc.dll")]static extern int AccessibleChildren(IAccessible parent,int start,int count,[Out,MarshalAs(UnmanagedType.LPArray,SizeParamIndex=2)] object[] children,out int received);
}
