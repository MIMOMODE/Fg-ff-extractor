using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

namespace Korvi;

// Out-of-order torrent writes can otherwise reserve the whole gap between
// the beginning of a file and the first received piece on NTFS.
static class SparseParts
{
    const uint SetSparse=0x900C4;
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool DeviceIoControl(SafeFileHandle file,uint code,IntPtr input,int inputSize,
        IntPtr output,int outputSize,out uint returned,IntPtr overlapped);

    // Only flat data archives selected by a validated article qualify.
    // Online-Fix can include a separate Fix Repair subdirectory.
    internal static bool IsDataFile(string path,long length,bool online)=>
        length>=8*1024*1024 && Regex.IsMatch(path,online?
            @"^[^\\/]+(?:-OFME(?:\.part\d+)?\.(?:rar|zip|7z)|\.part(?:\d+\.rar|0*1\.exe))\z":
            @"^[^\\/]+\.(?:dd|doi)\z",RegexOptions.IgnoreCase);

    internal static bool Prepare(string root,string part){
        if(!part.EndsWith(".!mt",StringComparison.OrdinalIgnoreCase))return false;
        string full=Path.GetFullPath(part);
        var dir=Path.GetDirectoryName(full);
        if(dir==null || (!dir.Equals(root,StringComparison.OrdinalIgnoreCase) &&
           !string.Equals(Path.GetDirectoryName(dir),root,StringComparison.OrdinalIgnoreCase)))return false;
        Guard.SafeDirectory(dir);
        // CreateNew prevents us from changing or truncating any existing file.
        if(File.Exists(full))return false;
        try{
            using var handle=File.OpenHandle(full,FileMode.CreateNew,FileAccess.Write,FileShare.None);
            return DeviceIoControl(handle,SetSparse,IntPtr.Zero,0,IntPtr.Zero,0,out _,IntPtr.Zero);
        }catch(IOException) when(File.Exists(full)){return false;}
    }
}
