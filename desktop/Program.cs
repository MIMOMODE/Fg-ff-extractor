using System.Text;

namespace Korvi;

static class Program
{
    [STAThread]
    static int Main(string[] args){
        if(args.Length>0 && args[0].StartsWith("chrome-extension://",StringComparison.Ordinal)){
            if(args[0]!=Bridge.Origin) return 3;
            Bridge.HostLoop().GetAwaiter().GetResult();
            return 0;
        }
#if DEBUG
        if(args.Length==2 && args[0]=="--test")return Checks.Run(args[1]).GetAwaiter().GetResult();
#endif
        ApplicationConfiguration.Initialize();
#if DEBUG
        if(args.Length==2 && args[0]=="--visual")return Window.TestView(args[1]);
#endif
        try {
            if(args.SequenceEqual(["--unregister"])){
                Bridge.Unregister();
                return 0;
            }
            if(args.Contains("--install") || Path.GetFileNameWithoutExtension(Environment.ProcessPath)!.EndsWith("-setup",StringComparison.OrdinalIgnoreCase)){
                if(MessageBox.Show("Install Korvi Manager for this Windows user and connect Chrome and Edge? You can enable startup at sign-in under Settings.","Korvi Manager "+Application.ProductVersion,MessageBoxButtons.OKCancel)==DialogResult.OK)
                    Bridge.Install();
                return 0;
            }
            using var mutex=new Mutex(true,@"Local\"+Bridge.Pipe,out bool first);
            if(!first){
                if(!args.Contains("--background")) Bridge.Call(Encoding.UTF8.GetBytes("{\"type\":\"show\"}"),false).GetAwaiter().GetResult();
                return 0;
            }
            string data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Korvi","data");
            string downloads=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),"Downloads","Korvi");
#if DEBUG
            if(Environment.GetEnvironmentVariable("KORVI_TEST_HOME") is string test){
                data=Path.Combine(test,"data");downloads=Path.Combine(test,"downloads");
            }
#endif
            HttpMessageHandler? testPeer=null;
#if DEBUG
            if(Environment.GetEnvironmentVariable("KORVI_TEST_HOME")!=null)testPeer=new Checks.Peer();
#endif
            using var app=new Manager(data,downloads,testPeer);
            using var gui=new Window(app,args.Contains("--background"));
            Application.Run(gui);
            return 0;
        }catch(Exception ex){
            if(!args.Contains("--background")) MessageBox.Show(ex.Message,"Korvi Manager",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}
