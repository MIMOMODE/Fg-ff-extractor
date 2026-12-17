using System.Diagnostics;
using static Korvi.Ink;

namespace Korvi;

internal sealed class SetupWindow:Form
{
    readonly Action install;
    readonly Func<CancellationToken,Task<bool>> open;
    readonly CancellationTokenSource closing=new();
    readonly List<Control> welcome=[],guide=[];
    readonly ActionButton confirm,cancel,copy,chrome,done;
    readonly TextBox path;
    readonly string extension;
    readonly Label status;
    readonly System.Windows.Forms.Timer copied=new(){Interval=2200};
    bool installing,opening;
    public bool Installed {get;private set;}
    int Px(int value)=>(int)Math.Round(value*DeviceDpi/96f);

    internal SetupWindow():this(Bridge.Root,SetupPackage.Install,ct=>ChromeSetup.Open(Bridge.Root,ct)){}
    internal SetupWindow(string root,Action install,Func<CancellationToken,Task<bool>> open){
        this.install=install;this.open=open;
        Text="Korvi Setup";
        AutoScaleMode=AutoScaleMode.None;FormBorderStyle=FormBorderStyle.FixedDialog;
        StartPosition=FormStartPosition.CenterScreen;MaximizeBox=false;
        BackColor=Back;ForeColor=Paper;DoubleBuffered=true;Font=Face(Px(14));
        ClientSize=new(Px(556),Px(478));
        Icon=Icon.ExtractAssociatedIcon(Environment.ProcessPath!)!;

        T(null,"Korvi",77,22,100,32,21,Paper,true);
        T(null,"v"+Application.ProductVersion,140,25,75,28,13,Soft);
        T(welcome,"Install Korvi",28,80,490,44,28,Paper,true);
        T(welcome,"One setup for your Windows account. No administrator access needed.",29,126,505,22,14,Soft);
        T(welcome,"Korvi Manager",82,178,421,26,16,Paper,true);
        T(welcome,"Manage downloads, speed limits and schedules on this PC.",82,204,424,22,14,Soft);
        T(welcome,"Chrome extension",82,256,421,26,16,Paper,true);
        T(welcome,"Setup saves the files and opens Chrome. You load the folder.",82,282,430,22,14,Soft);
        T(welcome,"Install location",29,338,480,22,13,Soft,true);
        T(welcome,root,29,362,498,24,14,Paper);
        cancel=B(welcome,"Cancel","",Close,27,413,104);
        confirm=B(welcome,"Install and open Chrome","down",InstallNow,282,413,247,true);
        AcceptButton=confirm;CancelButton=cancel;

        T(guide,"Manager installed",336,24,192,28,14,Mint,true,ContentAlignment.MiddleRight);
        T(guide,"Add Korvi to Chrome",28,76,492,40,27,Paper,true);
        T(guide,"1",34,131,27,27,14,Lilac,true,ContentAlignment.MiddleCenter);
        T(guide,"In Chrome, turn on Developer mode at the top right.",75,130,450,29,15,Paper);
        T(guide,"2",34,173,27,27,14,Lilac,true,ContentAlignment.MiddleCenter);
        T(guide,"Click Load unpacked. Paste this path in the folder picker.",75,172,457,29,15,Paper);
        extension=Path.Combine(root,"extension");
        path=new TextBox{Text=extension,ReadOnly=true,BorderStyle=BorderStyle.None,
            BackColor=Ink.Panel,ForeColor=Paper,AccessibleName="Extension folder",Font=Face(Px(14))};
        Place(guide,path,44,225,342,23);
        copy=B(guide,"Copy path","",CopyPath,396,213,120,true);
        copied.Tick+=(_,_)=>{copied.Stop();copy.Text="Copy path";};
        T(guide,"3",34,276,27,27,14,Lilac,true,ContentAlignment.MiddleCenter);
        T(guide,"Click Select Folder. Keep the folder in place.",75,275,447,29,15,Paper);
        T(guide,"Already loaded from this folder? Click Reload on the Korvi card.",29,319,505,25,14,Soft);
        status=T(guide,"",29,353,502,43,14,Lilac);
        chrome=B(guide,"Open Chrome","",OpenChrome,27,413,147);
        B(guide,"Open folder","folder",OpenFolder,184,413,147);
        done=B(guide,"Done","check",Close,394,413,135,true);
        foreach(var c in guide)c.Visible=false;
    }

    void Place(List<Control>? group,Control control,int x,int y,int width,int height){
        control.SetBounds(Px(x),Px(y),Px(width),Px(height));
        Controls.Add(control);group?.Add(control);
    }
    Label T(List<Control>? group,string text,int x,int y,int width,int height,int size,Color color,
            bool strong=false,ContentAlignment align=ContentAlignment.MiddleLeft){
        var label=new Label{Text=text,AutoSize=false,AutoEllipsis=true,BackColor=Color.Transparent,
            ForeColor=color,TextAlign=align,UseMnemonic=false,Font=Face(Px(size),strong)};
        Place(group,label,x,y,width,height);
        return label;
    }
    ActionButton B(List<Control> group,string text,string glyph,Action click,int x,int y,int w,bool primary=false){
        var button=new ActionButton(text,glyph,click,primary);
        Place(group,button,x,y,w,42);
        return button;
    }

    protected override void OnPaint(PaintEventArgs e){
        base.OnPaint(e);
        var g=e.Graphics;g.Prepare(this);
        g.DrawIcon(Icon!,new Rectangle(29,20,36,36));
        g.Line(28,408,528,408,Edge);
        if(!Installed){
            g.Box(28,160,500,162,13,Ink.Panel,Edge);
            g.Line(47,241,507,241,Edge);
            g.IconAt("down",45,191,22,Lilac);
            g.IconAt("folder",45,268,22,Lilac);
        }else{
            foreach(int y in new[]{131,173,276})g.Box(34,y,27,27,13,Hex(0x30284f));
            g.Box(29,209,498,50,10,Ink.Panel,Edge);
        }
    }

    async void InstallNow(){
        if(installing || Installed)return;
        installing=true;UseWaitCursor=true;
        cancel.Enabled=confirm.Enabled=false;confirm.Text="Installing…";
        try{
            await Task.Run(install);
            Installed=true;
            foreach(var c in welcome)c.Visible=false;
            foreach(var c in guide)c.Visible=true;
            AcceptButton=copy;CancelButton=done;copy.Focus();
            Invalidate();
        }catch(Exception ex){
            MessageBox.Show(this,ex.Message,"Korvi setup could not finish",MessageBoxButtons.OK,MessageBoxIcon.Warning);
            confirm.Text="Try again";cancel.Enabled=confirm.Enabled=true;
        }finally{installing=false;UseWaitCursor=false;}
        if(Installed)OpenChrome();
    }

    async void OpenChrome(){
        if(opening || !Installed || IsDisposed)return;
        opening=true;chrome.Enabled=false;
        status.Text="Opening "+ChromeSetup.Address;
        // Keep the guide visible while the new Chrome window appears. Never keep it above the folder picker.
        TopMost=true;
        bool navigated=false;
        try{navigated=await open(closing.Token);}
        catch(Exception ex) when(ex is OperationCanceledException or IOException or System.ComponentModel.Win32Exception
            or UnauthorizedAccessException or InvalidOperationException or System.Runtime.InteropServices.COMException){}
        finally{
            if(!IsDisposed && !Disposing){
                TopMost=false;
                chrome.Enabled=true;opening=false;
                status.Text=navigated?"Chrome page   ·   "+ChromeSetup.Address:
                    "If Chrome didn’t open the Extensions page, enter "+ChromeSetup.Address+" in the address bar.";
            }
        }
    }
    void CopyPath(){
        try{
            Clipboard.SetText(path.Text);copy.Text="Copied";
            copied.Stop();copied.Start();
        }catch(System.Runtime.InteropServices.ExternalException){
            path.Focus();path.SelectAll();
            status.Text="Press Ctrl+C to copy the selected path.";
        }
    }
    void OpenFolder(){
        Process.Start(new ProcessStartInfo(extension){UseShellExecute=true})?.Dispose();
    }
    protected override void OnFormClosing(FormClosingEventArgs e){
        if(installing && e.CloseReason==CloseReason.UserClosing)e.Cancel=true;
        base.OnFormClosing(e);
    }
    protected override void Dispose(bool disposing){
        if(disposing && !IsDisposed){closing.Cancel();copied.Dispose();closing.Dispose();}
        base.Dispose(disposing);
    }
}
