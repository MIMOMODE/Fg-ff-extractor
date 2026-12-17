using System.Text;

namespace Korvi;

static class Program
{
    [STAThread]
    static int Main(string[] args){
        if(args.Length>0 && (args[0].StartsWith("chrome-extension://",StringComparison.Ordinal) ||
            args[0].EndsWith(".json",StringComparison.OrdinalIgnoreCase))){
            if(args[0]!=Bridge.Origin && !Bridge.IsFirefoxHost(args))return 3;
            Bridge.HostLoop().GetAwaiter().GetResult();
            return 0;
        }
#if DEBUG
        if(args.Length==2 && args[0]=="--test")return Checks.Run(args[1]).GetAwaiter().GetResult();
#endif
        if(args.Length==2 && args[0]=="--verify-package")return SetupPackage.Matches(args[1])?0:2;
        ApplicationConfiguration.Initialize();
#if DEBUG
        if(args.Length==2 && args[0]=="--visual")return Window.TestView(args[1]);
#endif
        try {
            if(args.SequenceEqual(["--unregister"])){
                Bridge.Unregister();
                return 0;
            }
            if(args.Contains("--install") || SetupPackage.IsInstaller(Environment.ProcessPath!)){
                using var setup=new SetupWindow();
                Application.Run(setup);
                return setup.Installed?0:1;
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
