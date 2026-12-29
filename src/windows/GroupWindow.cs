using System;
using System.Text;
using System.Linq;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Text.RegularExpressions;

// .NET Framework helper. Only bind the exact detached window. Movement is isolated in GroupPaging.
internal static class GroupWindow {
    [UnmanagedFunctionPointer(CallingConvention.Winapi)] delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int size);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd, out Rect area);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint flags);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr dpi);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32.dll")] internal static extern IntPtr GetForegroundWindow();
    struct Rect { public int left, top, right, bottom; }
    internal class Target {
        public IntPtr handle;
        public string token, version;
        public int width,height,dpi;
        public uint pid;
        public bool minimized, qq;
    }
    static bool IsClientProcess(Process process,bool qq){
        var name=process.ProcessName;
        if(qq)
            return String.Equals(name,"QQ",StringComparison.OrdinalIgnoreCase) ||
                String.Equals(name,"QQNT",StringComparison.OrdinalIgnoreCase);
        return String.Equals(name,"Weixin",StringComparison.OrdinalIgnoreCase) ||
            String.Equals(name,"WeChat",StringComparison.OrdinalIgnoreCase) ||
            String.Equals(name,"WeChatAppEx",StringComparison.OrdinalIgnoreCase);
    }
    static List<IntPtr> Windows(){
        var result=new List<IntPtr>();
        EnumWindows((hwnd,ignored)=>{if(IsWindowVisible(hwnd))result.Add(hwnd);return true;},IntPtr.Zero);
        return result;
    }
    static string Title(IntPtr hwnd){
        var title=new StringBuilder(256);
        return GetWindowText(hwnd,title,title.Capacity)>0?title.ToString():"";
    }
    static int Dpi(IntPtr hwnd){
        var dpi=(int)GetDpiForWindow(hwnd);
        return dpi>0?dpi:96;
    }
    static string ProductVersion(Process process){
        try{return process.MainModule.FileVersionInfo.ProductVersion??"";}catch{return "";}
    }
    static Target Locate(string name,bool qq){
        if(String.IsNullOrWhiteSpace(name) || name.Length>100 || name!=name.Trim() ||
            Regex.IsMatch(name,@"^(QQ|QQNT|腾讯QQ|QQ频道|QQ音乐|QQ空间|群聊|消息|消息阅读|微信|Weixin|WeChat|微信电脑版|微信读书|聊天记录|文件传输助手|通讯录|朋友圈|搜一搜|小程序|收藏|设置|图片|视频)$|[\p{Cc}\p{Cf}]",RegexOptions.IgnoreCase))
            throw new Exception("unsafe");
        Target found = null;
        foreach(var h in Windows()) {
            if(!qq && Title(h)!=name)continue;
            uint id;
            GetWindowThreadProcessId(h,out id);
            try {
                using(var p=Process.GetProcessById((int)id)){
                    if(!IsClientProcess(p,qq) || p.SessionId!=Process.GetCurrentProcess().SessionId) continue;
                    var dpi=Dpi(h);
                    if(qq && (IsIconic(h)||!QQGroup.Matches(h,name,dpi)))continue;
                    if(found!=null) throw new Exception("multiple");
                    Rect r;
                    if(!GetClientRect(h,out r)) throw new Exception("noSize");
                    found = new Target { handle=h, qq=qq, version=ProductVersion(p),pid=id,
                        token=(qq?"qq-":"")+id+"-"+p.StartTime.ToUniversalTime().Ticks+"-"+h.ToInt64()+"-"+r.right+"-"+r.bottom+"-"+dpi,
                        width=r.right, height=r.bottom, dpi=dpi, minimized=IsIconic(h) };
                }
            } catch(ArgumentException) { continue; }
        }
        if(found==null) throw new Exception("missing");
        return found;
    }
    internal static Target Bind(string name,bool qq=false) {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        return Locate(name,qq);
    }
    internal static void Validate(string name,Target first) {
        var last=Locate(name,first.qq);
        if(first.token!=last.token || last.minimized || first.height!=last.height || first.width!=last.width || first.dpi!=last.dpi)
            throw new Exception("changed");
    }
    // During a short burst, check the already-bound handle on each step.
    // Full process, title, layout and uniqueness checks bracket every burst.
    internal static void CheckStep(string name,Target t){
        uint id;Rect r;
        var title=new StringBuilder(256);
        GetWindowThreadProcessId(t.handle,out id);
        if(t.qq)throw new Exception("unsafe");
        GetWindowText(t.handle,title,256);
        if(id!=t.pid||title.ToString()!=name||IsIconic(t.handle)||!IsWindowVisible(t.handle)||
           !GetClientRect(t.handle,out r)||r.right!=t.width||r.bottom!=t.height||GetDpiForWindow(t.handle)!=t.dpi)
            throw new Exception("changed");
    }
    internal static Bitmap Capture(string name,Target t,string consent){
        if(t.token!=consent) throw new Exception("changed");
        if(t.minimized) throw new Exception("minimized");
        if(t.width<300 || t.height<310 || (long)t.width*t.height>16000000 || t.dpi<=0) throw new Exception("noSize");
        var bmp=new Bitmap(t.width,t.height,PixelFormat.Format32bppRgb);
        try {
            Validate(name,t);
            using(var g=Graphics.FromImage(bmp)){
                IntPtr dc=g.GetHdc();
                try { if(!PrintWindow(t.handle,dc,3)) throw new Exception("blank"); }
                finally { g.ReleaseHdc(dc); }
            }
            Validate(name,t);
            return bmp;
        } catch { bmp.Dispose(); throw; }
    }
    internal static byte[] Pixels(Bitmap bmp) {
        var region=new Rectangle(0,0,bmp.Width,bmp.Height);
        var data=bmp.LockBits(region,ImageLockMode.ReadOnly,PixelFormat.Format32bppRgb);
        try{
            var b=new byte[bmp.Width*bmp.Height*4];
            Marshal.Copy(data.Scan0,b,0,b.Length);
            return b;
        } finally {bmp.UnlockBits(data);}
    }
}
