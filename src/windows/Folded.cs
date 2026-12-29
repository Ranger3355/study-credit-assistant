using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;

// Narrow, opt-in support for the short ellipsis + 更多 control in incoming
// light-theme text bubbles. No coordinates are accepted from the caller.
internal static class Folded {
    [UnmanagedFunctionPointer(CallingConvention.Winapi)] delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(
        IntPtr hwnd,uint message,UIntPtr button,IntPtr point,uint flags,uint timeout,out UIntPtr result);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h,uint msg,UIntPtr param,IntPtr point);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint id);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder text,int size);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h,out NativeRect r);
    struct NativeRect {public int left,top,right,bottom;}
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h,ref Point p);
    static readonly object Skipped=new {ok=true,expanded=false};
    static bool Verify(GroupWindow.Target t,Reader.Request r,IntPtr h,int w,int height,int dpi){
        GroupWindow.Validate(r.name,t);
        uint id;
        var thread=GetWindowThreadProcessId(t.handle,out id);
        NativeRect rc;
        var focus=GroupWindow.GetForegroundWindow();
        var selected=Related(t);
        return selected.Count==1 && selected[0]==h && !IsIconic(h) && focus!=t.handle && focus!=h &&
          GetWindowThreadProcessId(h,out id)==thread && id==t.pid && GetDpiForWindow(h)==dpi &&
          GetClientRect(h,out rc)&&rc.right==w&&rc.bottom==height;
    }
    static bool Move(IntPtr h,int w,int height){
        var p=new Point(w/2,height/2);
        if(!ClientToScreen(h,ref p)||p.X<short.MinValue||p.X>short.MaxValue||p.Y<short.MinValue||p.Y>short.MaxValue)return false;
        UIntPtr result;
        return SendMessageTimeout(h,0x020A,new UIntPtr(unchecked((uint)(-120<<16))),
          new IntPtr((p.Y<<16)|(p.X&0xffff)),0x23,600,out result)!=IntPtr.Zero;
    }
    static string Key(string value) {
        return Regex.Replace(value.Normalize(System.Text.NormalizationForm.FormKC),@"[\s\p{P}]+","");
    }
    static bool Join(List<string> rows, string[] more){
        // Align whole rows in the shared region, retaining OCR corrections
        // from the first exposure. A repeated ambiguous paragraph is a gap.
        int offset=0,best=0;
        for(int n=Math.Min(rows.Count,more.Length);n>=1;n--){
            int chars=0,matching=0;
            for(int i=0;i<n;i++){
                string a=Key(rows[rows.Count-n+i]),b=Key(more[i]);
                if(a==b&&a.Length>1){chars+=a.Length;matching++;}
            }
            if(chars>=16 && matching>=2 && matching>=n*.65){
                if(matching==best)return false;
                if(matching>best){best=matching;offset=n;}
            }
        }
        if(offset==0)return false;
        rows.AddRange(more.Skip(offset));
        return true;
    }
    static object FullText(GroupWindow.Target t,Reader.Request r,IntPtr h,string expected){
        NativeRect rc;
        if(!GetClientRect(h,out rc))return Skipped;
        int w=rc.right,height=rc.bottom,dpi=(int)GetDpiForWindow(h);
        double scale=dpi/96.0;
        if(dpi<=0||w>3400||height>3400||w<500*scale||height<340*scale)return Skipped;
        var rows=new List<string>();
        var timer=System.Diagnostics.Stopwatch.StartNew();
        bool verified=false;
        string previous=null;
        try{
            for(int page=0;page<15&&timer.ElapsedMilliseconds<14500;page++){
                if(!Verify(t,r,h,w,height,dpi))return Skipped;
                using(var bmp=new Bitmap(w,height,PixelFormat.Format32bppRgb)){
                    using(var g=Graphics.FromImage(bmp)){
                        var dc=g.GetHdc();try{if(!PrintWindow(h,dc,3))return Skipped;}finally{g.ReleaseHdc(dc);}
                    }
                    if(!Verify(t,r,h,w,height,dpi))return Skipped;
                    var boxes=Reader.Measure(bmp).Where(l=>l.x>25*scale && l.right<w-18*scale &&
                        l.y>=32*scale && l.bottom<=height-2*scale && l.bottom-l.y>=11*scale)
                      .OrderBy(l=>l.y).ToArray();
                    if(boxes.Length==0)return Skipped;
                    var next=boxes.Select(l=>l.text.Trim()).ToArray();
                    if(page==0){
                        if(expected.Length<2||!Key(next[0]).StartsWith(expected,StringComparison.Ordinal))return new {ok=true,expanded=false,why="prefix"};
                        verified=true;
                        rows.AddRange(next);
                    }else if(String.Join("\n",next)==previous){
                        if(!Verify(t,r,h,w,height,dpi))return Skipped;
                        var full=String.Join("\n",rows);
                        if(full.Length>9000||full.Length<28||page==1&&boxes.Last().bottom>height-15*scale)return Skipped;
                        return new {ok=true,expanded=true,text=full,pages=page,tail=boxes.Last().bottom,height=height};
                    }else if(!Join(rows,next))return new {ok=true,expanded=false,why="join",pages=page,lines=next.Length};
                    previous=String.Join("\n",next);
                }
                for(int k=0;k<(height>540*scale?2:1);k++){
                    if(!Verify(t,r,h,w,height,dpi)||!Move(h,w,height))return Skipped;
                    Thread.Sleep(55);
                }
                Thread.Sleep(210);
            }
            return Skipped;
        }finally{
            // Close only the new, verified reader created during this call.
            if(verified&&Verify(t,r,h,w,height,dpi)){
                UIntPtr ignored;
                SendMessageTimeout(h,0x0010,UIntPtr.Zero,IntPtr.Zero,0x23,600,out ignored);
            }
        }
    }
    static List<IntPtr> Related(GroupWindow.Target t){
        var list=new System.Collections.Generic.List<IntPtr>();
        EnumWindows((h,ignored)=>{
            if(h==t.handle||!IsWindowVisible(h))return true;
            var title=new StringBuilder(64);
            GetWindowText(h,title,title.Capacity);
            if(title.Length==0 || !title.ToString().StartsWith("消息阅读",StringComparison.Ordinal))return true;
            uint id;
            GetWindowThreadProcessId(h,out id);
            if(id==t.pid)list.Add(h);
            return true;
        },IntPtr.Zero);
        return list;
    }
    static int S(double x,double scale){return (int)Math.Round(x*scale);}
    static bool Bubble(byte[] a,int w,int x,int y){
        int j=(w*y+x)*4;
        return Math.Abs(a[j]-240)<=2 && Math.Abs(a[j+1]-238)<=2 && Math.Abs(a[j+2]-238)<=2;
    }
    // Only a complete, single-line bubble with a short non-URL preview,
    // confirmed blue two-glyph suffix and the expected margins can qualify.
    internal sealed class Marker {internal Rectangle rect; internal string prefix;}
    internal static List<Marker> Find(Bitmap image,byte[] pixels,int dpi,LineReader ocr,Reader.Box[] observed=null) {
        var marks=new List<Marker>();
        if(ocr==null)return marks;
        double s=dpi/96.0;
        int w=image.Width,h=image.Height,x=S(59,s);
        if(w<S(250,s)||h<S(60,s))return marks;
        // Prefer the line boxes already produced for this frame. This keeps
        // fold detection independent of bubble fill and link colours, which
        // vary between WeChat themes and DPI settings.
        if(observed!=null) {
            foreach(var line in observed.OrderBy(l=>l.y)) {
                if(line==null||String.IsNullOrWhiteSpace(line.text))continue;
                var value=Regex.Replace(line.text.Normalize(System.Text.NormalizationForm.FormKC),@"\s","");
                if(value.Length<4||!value.EndsWith("更多",StringComparison.Ordinal))continue;
                var prefix=value.Substring(0,value.Length-2);
                if(Regex.IsMatch(prefix,@"链接|网址|点击|查看|扫码|邀请|详情|下载"))continue;
                if(!Regex.IsMatch(prefix,@"^(?:20\d{2}(?:[./年-]\d{1,2}月?)?|[\u4e00-\u9fff]{2,12})[.。…]{2,}$"))continue;
                if(line.x<S(25,s)||line.right>image.Width-S(18,s)||line.y<S(32,s)||line.bottom>image.Height-S(2,s))continue;
                if(line.bottom-line.y<S(10,s)||line.bottom-line.y>S(70,s)||line.right-line.x>S(520,s))continue;
                int suffix=Math.Max(S(22,s),(line.bottom-line.y)*3);
                int left=Math.Max(line.x,line.right-suffix);
                marks.Add(new Marker {
                    prefix=Key(prefix),
                    rect=Rectangle.FromLTRB(left,line.y,line.right,line.bottom),
                });
            }
            if(marks.Count>0)return marks;
        }
        for(int y=1;y<h-1;y++) {
            if(!Bubble(pixels,w,x,y))continue;
            int top=y;
            while(y<h-1&&Bubble(pixels,w,x,y+1))y++;
            if(top<S(3,s)||y>=h-S(3,s)||y-top<S(31,s)||y-top>S(38,s))continue;
            int mid=(top+y)/2;
            int left=w,right=0,first=h,last=0,count=0;
            for(int row=top;row<=y;row++)for(int col=S(62,s);col<S(230,s);col++) {
                int j=(w*row+col)*4;
                if(Math.Abs(pixels[j]-130)>2||Math.Abs(pixels[j+1]-75)>2||Math.Abs(pixels[j+2]-48)>2)continue;
                left=Math.Min(left,col);right=Math.Max(right,col);
                first=Math.Min(first,row);last=Math.Max(last,row);count++;
            }
            if(count<30*s*s || left<S(94,s)||right>S(207,s)||right-left<S(22,s)||right-left>S(30,s)
              || last-first<S(10,s)||last-first>S(16,s)||Math.Abs((first+last)/2-mid)>S(3,s))continue;
            if(!Bubble(pixels,w,right+S(6,s),mid)||Bubble(pixels,w,right+S(19,s),mid))continue;
            int start=S(64,s);
            double confidence;
            ocr.BeginFrame();
            string rowText=ocr.Read(image,Rectangle.FromLTRB(start,first,right+2,last+1),"",out confidence);
            rowText=Regex.Replace(rowText.Normalize(System.Text.NormalizationForm.FormKC),@"\s",""); 
            if(confidence<.87 || !Regex.IsMatch(rowText,@"^(?:20\d{2}[./年-]\d{0,2}月?|【?[\u4e00-\u9fff]{2,7}】?)[.。]{2,}更多$"))continue;
            if(Regex.IsMatch(rowText,@"链接|网址|点击|查看|扫码|邀请|详情|下载"))continue;
            string more=ocr.Read(image,Rectangle.FromLTRB(left,first,right+1,last+1),"",out confidence);
            if(more!="更多" || confidence<.88)continue;
            marks.Add(new Marker {prefix=Key(rowText.Substring(0,rowText.Length-2)),rect=Rectangle.FromLTRB(left,first,right+1,last+1)});
        }
        return marks;
    }
    internal static object Expand(GroupWindow.Target t, Reader.Request r, Rectangle pane,
                                   Rectangle mark, string digest,string prefix){
        if(String.IsNullOrEmpty(prefix)||!r.stream||!r.allowPaging||!r.allowExpand||r.op!="history"||r.move!="expand"
          ||r.route!="window"||r.lease!=t.token||mark.IsEmpty||digest!=r.last)
            return new {ok=true,expanded=false};
        Thread.Sleep(90);
        using(var fresh=GroupWindow.Capture(r.name,t,r.lease))
        using(var crop=fresh.Clone(pane,PixelFormat.Format32bppRgb))
        using(var sha=SHA256.Create()){
            if(Convert.ToBase64String(sha.ComputeHash(GroupWindow.Pixels(crop)))!=digest)
                return new {ok=true,expanded=false};
        }
        int x=pane.Left+mark.Left+mark.Width/4, y=pane.Top+mark.Top+mark.Height/2;
        if(!pane.Contains(x,y)||GroupWindow.GetForegroundWindow()==t.handle)
            throw new Exception("foreground");
        GroupWindow.Validate(r.name,t);
        var pos=new IntPtr((y<<16)|(x&0xffff));
        UIntPtr result;
        var before=Related(t);
        if(before.Count>0)return new {ok=true,expanded=false,why="open"};
        if(SendMessageTimeout(t.handle,0x0200,UIntPtr.Zero,pos,0x23,600,out result)==IntPtr.Zero)
            throw new Exception("unsupported");
        Thread.Sleep(110);
        GroupWindow.CheckStep(r.name,t);
        if(GroupWindow.GetForegroundWindow()==t.handle)throw new Exception("foreground");
        // Keep both hover points strictly inside the verified text suffix.
        pos=new IntPtr((y<<16)|((x+1)&0xffff));
        if(SendMessageTimeout(t.handle,0x0200,UIntPtr.Zero,pos,0x23,600,out result)==IntPtr.Zero)
            throw new Exception("unsupported");
        Thread.Sleep(80);
        GroupWindow.Validate(r.name,t);
        using(var check=GroupWindow.Capture(r.name,t,r.lease))
        using(var current=check.Clone(pane,PixelFormat.Format32bppRgb))
        using(var sha=SHA256.Create()){
            if(Convert.ToBase64String(sha.ComputeHash(GroupWindow.Pixels(current)))!=digest)
                return new {ok=true,expanded=false,hover=true};
        }
        if(GroupWindow.GetForegroundWindow()==t.handle)throw new Exception("foreground");
        if(Related(t).Count!=0)return Skipped;
        // Client coordinates, directed only to this bound window. No cursor movement.
        if(!PostMessage(t.handle,0x0201,new UIntPtr(1),pos))
            throw new Exception("unsupported");
        Thread.Sleep(65);
        GroupWindow.CheckStep(r.name,t);
        if(!PostMessage(t.handle,0x0202,UIntPtr.Zero,pos))
            throw new Exception("unsupported");
        Thread.Sleep(520);
        GroupWindow.Validate(r.name,t);
        var opened=Related(t);
        for(int n=0;opened.Count==0&&n<20;n++){Thread.Sleep(90);GroupWindow.Validate(r.name,t);opened=Related(t);}
        if(opened.Count!=1)return new {ok=true,expanded=false,why="absent"};
        return FullText(t,r,opened[0],prefix);
    }
}
