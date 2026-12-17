using Accessibility;
using Microsoft.Win32;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace Korvi;

// Chrome on Windows may replace chrome:// URLs passed on the command line with a blank tab.
// Open our own local guide. Navigate only its address bar, and leave Chrome's settings to the user.
internal static class ChromeSetup
{
    public const string Address="chrome://extensions/";
    public const string Guide="Chrome setup.html";
    const string Caption="Korvi setup";
    internal static byte[] GuideContent(string extension)=>Encoding.UTF8.GetBytes($$"""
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
        </style><main><b>Korvi Manager installed</b><h1>Add Korvi to Chrome</h1>
        <ol><li>Enter <code>{{Address}}</code> in Chrome’s address bar.</li>
        <li>Turn on <strong>Developer mode</strong>, then choose <strong>Load unpacked</strong>.</li>
        <li>Select the folder below. The Korvi setup window has a <strong>Copy path</strong> button.</li></ol>
        <pre><code>{{System.Net.WebUtility.HtmlEncode(extension)}}</code></pre>
        <p>Keep this folder in place. If you already loaded Korvi from here, click Reload on its card.</p>
        <p>In Korvi, choose Settings → Open Korvi Manager to check the connection.</p></main></html>
        """);
    internal static string? FindChrome(){
        var paths=new List<string?>();
        foreach(string variable in new[]{"ProgramFiles","ProgramFiles(x86)","LOCALAPPDATA"})
            if(Environment.GetEnvironmentVariable(variable) is string folder)
                paths.Add(Path.Combine(folder,@"Google\Chrome\Application\chrome.exe"));
        foreach(string hive in new[]{"HKEY_CURRENT_USER","HKEY_LOCAL_MACHINE"}){
            try{paths.Add((Registry.GetValue(hive+@"\Software\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe","",null) as string)?.Trim('"'));}
            catch(System.Security.SecurityException){}catch(UnauthorizedAccessException){}
        }
        return paths.FirstOrDefault(p=>p!=null && Path.IsPathFullyQualified(p) && !p.StartsWith(@"\\") &&
            Path.GetFileName(p).Equals("chrome.exe",StringComparison.OrdinalIgnoreCase) && File.Exists(p));
    }

    internal static async Task<bool> Open(string root,CancellationToken token){
        var chrome=FindChrome();
        if(chrome==null)return false;
        string url=new Uri(Path.Combine(root,Guide)).AbsoluteUri+"#"+Guid.NewGuid().ToString("N");
        var start=new ProcessStartInfo(chrome){UseShellExecute=false};
        start.ArgumentList.Add("--new-window");
        start.ArgumentList.Add(url);
        token.ThrowIfCancellationRequested();
        using var browser=Process.Start(start);
        if(browser==null)return false;
        for(int attempt=0;attempt<24;attempt++){
            await Task.Delay(250,token).ConfigureAwait(false);
            var window=GetForegroundWindow();
            if(window==IntPtr.Zero || !IsGuideWindow(window,chrome))continue;
            try{
                var guid=typeof(IAccessible).GUID;
                if(AccessibleObjectFromWindow(window,0xfffffffc,ref guid,out var rootElement)!=0 || rootElement==null)continue;
                var bar=AddressBar(rootElement,url,0);
                if(bar==null)continue;
                token.ThrowIfCancellationRequested();
                if(!IsGuideWindow(window,chrome))return false;
                bar.accSelect(1,0);
                if(!SameAddress(bar.get_accValue(0),url) || GetForegroundWindow()!=window ||
                   (Convert.ToInt32(bar.get_accState(0))&4)==0)return false;
                bar.set_accValue(0,Address);
                await Task.Delay(100,token).ConfigureAwait(false);
                if(!IsGuideWindow(window,chrome) || (Convert.ToInt32(bar.get_accState(0))&4)==0 ||
                    bar.get_accValue(0)!=Address)return false;
                // Enter goes only to this verified setup window. Never send global keystrokes.
                if(!PostMessage(window,0x100,13,0x001C0001))return false;
                PostMessage(window,0x101,13,unchecked((int)0xC01C0001));
                await Task.Delay(300,token).ConfigureAwait(false);
                return !IsGuideWindow(window,chrome);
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

    static bool IsGuideWindow(IntPtr window,string chrome){
        var title=new StringBuilder(256);
        if(GetForegroundWindow()!=window || GetWindowText(window,title,title.Capacity)==0 ||
           !title.ToString().StartsWith(Caption,StringComparison.Ordinal))return false;
        GetWindowThreadProcessId(window,out int pid);
        try{
            using var p=Process.GetProcessById(pid);
            return string.Equals(p.MainModule?.FileName,chrome,StringComparison.OrdinalIgnoreCase);
        }catch(Exception ex) when(ex is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception){return false;}
    }

    [DllImport("user32.dll")]static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern int GetWindowText(IntPtr h,StringBuilder text,int count);
    [DllImport("user32.dll")]static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll")]static extern bool PostMessage(IntPtr handle,uint msg,int key,int data);
    [DllImport("oleacc.dll")]static extern int AccessibleObjectFromWindow(IntPtr handle,uint objectId,ref Guid iid,[MarshalAs(UnmanagedType.Interface)]out IAccessible? result);
    [DllImport("oleacc.dll")]static extern int AccessibleChildren(IAccessible parent,int start,int count,[Out,MarshalAs(UnmanagedType.LPArray,SizeParamIndex=2)] object[] children,out int received);
}
