using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Text;
using System.Web.Script.Serialization;
using System.Security.Cryptography;
using System.Collections.Generic;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage.Streams;
using Windows.Globalization;
using Windows.Foundation;
using System.Threading;
using System.IO.Compression;
using System.IO;
using Rect = System.Drawing.Rectangle;
using Bitmap = System.Drawing.Bitmap;

internal static class Reader {
    public class Box {
        public int x {get;set;} public int right {get;set;}
        public int y {get;set;} public int bottom {get;set;}
        public string text {get;set;}
        public double score {get;set;}
    }
    public class Request {
        public int w {get;set;}
        public int h {get;set;}
        public Box[] lines {get;set;}
        public string op {get;set;}
        public string provider {get;set;}
        public string name {get;set;}
        public string lease {get;set;}
        public string last {get;set;}
        public bool stream {get;set;}
        public bool shortStep {get;set;}
        public int foldIndex {get;set;}
        public int pictureIndex {get;set;}
        public bool allowExpand {get;set;}
        public bool allowPaging {get;set;}
        public string move {get;set;}
        public string route {get;set;}
        public string data {get;set;}
    }
    static JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength=48000000 };
    // Two long rules bound the message list in the tested light theme.
    // If there is no clear editor separator, do not guess the bottom of the chat.
    static Rect Pane(Bitmap bmp,int dpi){
        var pixels=GroupWindow.Pixels(bmp);
        double scale=dpi/96.0;
        int w=bmp.Width,h=bmp.Height,top=-1,end=-1;
        int inset=(int)(18*scale);
        for(int y=(int)(40*scale);y<h-70*scale;y++){
            int ok=0;
            for(int x=inset;x<w-inset;x++){
                int j=(x+w*y)*4;
                if(pixels[j]>=195 && pixels[j]<=244 && pixels[j+1]==pixels[j] && pixels[j+2]==pixels[j]) ok++;
            }
            if(ok<(w-2*inset)*0.975) continue;
            if(y<=95*scale) top=y;
            else if(y>150*scale) end=y;
        }
        if(top<0 || end<top+65*scale || end-top>3500 || w>3500) throw new Exception("layout");
        return new Rect(inset,top+1,w-inset*2,end-top-1);
    }

    static OcrEngine engine;
    static LineReader local;
    static string Pack(byte[] pixels) {
        using(var output=new MemoryStream()){
           using(var zip=new DeflateStream(output,CompressionLevel.Fastest,true))
              zip.Write(pixels,0,pixels.Length);
           return Convert.ToBase64String(output.GetBuffer(),0,(int)output.Length);
        }
    }
    static Box[] Recognize(Bitmap source,bool preview=false){
        if(engine==null)engine=OcrEngine.TryCreateFromLanguage(new Language("zh-Hans-CN"));
        if(engine==null) throw new Exception("language");
        int factor=Math.Max(source.Width,source.Height)<=1350 ? 2:1;
        int w=source.Width*factor, h=source.Height*factor;
        using(var buf=new Bitmap(w,h,PixelFormat.Format32bppRgb))
        using(var bmp=new SoftwareBitmap(BitmapPixelFormat.Bgra8,w,h,BitmapAlphaMode.Ignore))
        using(var writer=new DataWriter()){
            if(factor!=1)using(var g=Graphics.FromImage(buf)){
                g.InterpolationMode=InterpolationMode.HighQualityBicubic;
                g.DrawImage(source,0,0,w,h);
            }
            writer.WriteBytes(GroupWindow.Pixels(factor==1?source:buf));
            bmp.CopyFromBuffer(writer.DetachBuffer());
            var op=engine.RecognizeAsync(bmp);
            for(int i=0;op.Status==AsyncStatus.Started && i<380;i++) Thread.Sleep(20);
            if(op.Status!=AsyncStatus.Completed) throw new Exception("ocr");
            var results=op.GetResults();
            var lines=new List<Box>();
            if(!preview&&local==null)local=LineReader.TryOpen();
            if(local!=null)local.BeginFrame();
            foreach(var l in results.Lines){
                if(l.Words.Count==0) continue;
                var bounds=l.Words.Select(word=>word.BoundingRect).ToArray();
                var box=Rect.FromLTRB((int)bounds.Min(r=>r.X)/factor,(int)bounds.Min(r=>r.Y)/factor,
                  (int)Math.Ceiling(bounds.Max(r=>r.X+r.Width)/factor),(int)Math.Ceiling(bounds.Max(r=>r.Y+r.Height)/factor));
                double score=-1;
                bool marker=Math.Abs((box.Left+box.Right-source.Width)/2)<32 && box.Width<source.Width*.43;
                if(marker&&local==null)local=LineReader.TryOpen();
                string value=local==null||(preview&&!marker)?l.Text:local.Read(source,box,l.Text,out score);
                lines.Add(new Box {text=value, x=box.Left, y=box.Top, right=box.Right, bottom=box.Bottom, score=score});
            }
            return lines.ToArray();
        }
    }
    internal static Box[] Measure(Bitmap b){return json.Deserialize<Box[]>(json.Serialize(Recognize(b)));}
    static object Read(Request r) {
        if(r.op=="refine"){
            if(r.w<1 || r.h<1 || r.w>3500 || r.h>20000 || (long)r.w*r.h>16500000 ||
               r.lines==null || r.lines.Length>1800 || r.data==null || r.data.Length>46000000)throw new Exception("layout");
            var pixels=new byte[r.w*r.h*4];
            using(var file=new MemoryStream(Convert.FromBase64String(r.data)))
            using(var input=new DeflateStream(file,CompressionMode.Decompress)){
               int offset=0;
               while(offset<pixels.Length){
                   int n=input.Read(pixels,offset,pixels.Length-offset);
                   if(n==0)throw new Exception("layout");
                   offset+=n;
               }
               if(input.ReadByte()!=-1)throw new Exception("layout");
            }
            using(var canvas=new Bitmap(r.w,r.h,PixelFormat.Format32bppRgb)){
                var data=canvas.LockBits(new Rect(0,0,r.w,r.h),ImageLockMode.WriteOnly,canvas.PixelFormat);
                try { System.Runtime.InteropServices.Marshal.Copy(pixels,0,data.Scan0,pixels.Length); }
                finally { canvas.UnlockBits(data); }
                local=LineReader.TryOpen();
                var result=new List<object>();
                foreach(var line in r.lines){
                    if(line.x<0||line.right>r.w||line.y<0||line.bottom>r.h||line.text==null)
                        throw new Exception("layout");
                    double score=-1;
                    var box=Rect.FromLTRB(line.x,line.y,line.right,line.bottom);
                    if(local!=null && result.Count%40==0)local.BeginFrame();
                    string value=local==null?line.text:local.Read(canvas,box,line.text,out score);
                    result.Add(new {text=value,score=score});
                }
                return new {ok=true,lines=result.ToArray()};
            }
        }
        if(r.op=="probe"){
            using(var key=Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion")){
                string version=null;
                bool running=false;
                foreach(var name in new[]{"Weixin","WeChat","WeChatAppEx"}){
                    foreach(var client in System.Diagnostics.Process.GetProcessesByName(name)){
                        using(client) {
                            if(client.SessionId!=System.Diagnostics.Process.GetCurrentProcess().SessionId) continue;
                            running=true;
                            try {version=client.MainModule.FileVersionInfo.ProductVersion;} catch {}
                        }
                    }
                    foreach(var root in new[]{"HKEY_CURRENT_USER","HKEY_LOCAL_MACHINE"})
                    foreach(var folder in new[]{@"\SOFTWARE\",@"\SOFTWARE\WOW6432Node\"}){
                        if(!String.IsNullOrEmpty(version)) break;
                        version=Microsoft.Win32.Registry.GetValue(root+folder+@"Microsoft\Windows\CurrentVersion\Uninstall\"+name,"DisplayVersion",null) as string;
                    }
                    if(running)break;
                }
                return new {ok=true,installed=version,running=running,build=key.GetValue("CurrentBuild")+"."+key.GetValue("UBR"),release=key.GetValue("DisplayVersion"),arch="x64"};
            }
        }
        var first=GroupWindow.GetForegroundWindow();
        if(r.op=="ocr"){
            using(var stream=new System.IO.MemoryStream(Convert.FromBase64String(r.data)))
            using(var image=new Bitmap(stream)){
                if(image.Width>3500 || image.Height>3500 || image.Width*image.Height>7000000) throw new Exception("noSize");
                return new { ok=true, lines=Recognize(image) };
            }
        }
        if(!String.IsNullOrEmpty(r.provider)&&r.provider!="qq"&&r.provider!="wechat")throw new Exception("unsafe");
        var t=GroupWindow.Bind(r.name,r.provider=="qq");
        if(r.op=="bind") return new {ok=true,lease=t.token,version=t.version,minimized=t.minimized};
        bool paging=r.op=="history";
        if(!paging && r.op!="read") throw new Exception("unsafe");
        if(!paging && !String.IsNullOrEmpty(r.move)) throw new Exception("unsafe");
        if(t.minimized) throw new Exception("minimized");
        if(t.token!=r.lease) throw new Exception("changed");
        GroupWindow.Validate(r.name,t);
        if(t.qq)return QQGroup.Read(t,r,first);
        var list=GroupText.ListIn(t);
        var route=paging && r.allowPaging && GroupText.Scrollable(list)?"access":
            paging && r.allowPaging && list==null?"window":"none";
        if(paging){
            if(r.allowPaging && first==t.handle)throw new Exception("foreground");
            if(r.route!=null && r.route!=route)throw new Exception("changed");
            if(r.move=="expand" && (!r.stream||!r.allowExpand||route!="window")) throw new Exception("unsafe");
            if(r.move!="peek" && r.move!="expand"){
                if(GroupWindow.GetForegroundWindow()==t.handle)throw new Exception("foreground");
                GroupWindow.Validate(r.name,t);
                if(route=="access")GroupText.Page(list,r.move);
                else if(route=="window"){
                    using(var snap=GroupWindow.Capture(r.name,t,r.lease))
                        GroupPaging.Step(t,r,Pane(snap,t.dpi),first);
                }
                else throw new Exception("unsupported");
                GroupWindow.Validate(r.name,t);
                if(t.handle==GroupWindow.GetForegroundWindow())throw new Exception("foreground");
                if(r.move=="latest"){
                    if(route=="access")return new {ok=true,focusSame=true,route=route,atBottom=true};
                    using(var last=GroupWindow.Capture(r.name,t,r.lease))
                    using(var area=last.Clone(Pane(last,t.dpi),PixelFormat.Format32bppRgb))
                    using(var hash=SHA256.Create()){
                        string stamp=Convert.ToBase64String(hash.ComputeHash(GroupWindow.Pixels(area)));
                        return new {ok=true,focusSame=paging&&r.allowPaging?t.handle!=GroupWindow.GetForegroundWindow():first==GroupWindow.GetForegroundWindow(),route=route,digest=stamp,atBottom=stamp==r.last};
                    }
                }
                list=GroupText.ListIn(t);
            }
        }
        string[] texts=GroupText.Read(list);
        GroupWindow.Validate(r.name,t);
        if(texts!=null){
            using(var hash=SHA256.Create()){
                string digest="text-"+Convert.ToBase64String(hash.ComputeHash(Encoding.UTF8.GetBytes(json.Serialize(texts))));
                return new {ok=true, method="text", route=route, same=r.last==digest, messages=r.last==digest?null:texts,
                    digest=digest,focusSame=paging&&r.allowPaging?t.handle!=GroupWindow.GetForegroundWindow():first==GroupWindow.GetForegroundWindow()};
            }
        }
        using(var frame=GroupWindow.Capture(r.name,t,r.lease)){
            var region=Pane(frame,t.dpi);
            using(var body=frame.Clone(region,PixelFormat.Format32bppRgb))
            using(var hasher=SHA256.Create()){
                var pixels=GroupWindow.Pixels(body);
                string digest=Convert.ToBase64String(hasher.ComputeHash(pixels));
                var same=r.last==digest && r.move!="expand";
                var lines=same?null:Recognize(body,r.stream);
                GroupWindow.Validate(r.name,t);
                var marks=new List<Folded.Marker>();
                if(!t.qq && !same && paging && route=="window"){
                    if(local==null)local=LineReader.TryOpen();
                    marks=Folded.Find(body,pixels,t.dpi,local,lines);
                }
                if(r.move=="expand"){
                    if(r.foldIndex<0||r.foldIndex>=marks.Count)return new {ok=true,expanded=false};
                    var chosen=marks[r.foldIndex];
                    return Folded.Expand(t,r,region,chosen.rect,digest,chosen.prefix);
                }
                return new {ok=true,route=route,folded=marks.Select(m=>m.rect.Top+m.rect.Height/2).ToArray(),w=body.Width,h=body.Height,dpi=t.dpi,same=same,lines=lines,digest=digest,
                  compressed=r.stream,pixels=same?null:r.stream?Pack(pixels):Convert.ToBase64String(pixels),focusSame=paging&&r.allowPaging?t.handle!=GroupWindow.GetForegroundWindow():first==GroupWindow.GetForegroundWindow()};
            }
        }
    }
    [MTAThread] static void Main() {
        Console.InputEncoding=new UTF8Encoding(false);
        Console.OutputEncoding=new UTF8Encoding(false);
        try {
            string name=null,lease=null,provider=null;
            bool expand=false,paging=false;
            for(int i=0;i<520;i++){
               var input=Console.ReadLine();
               if(input==null)break;
               var r=json.Deserialize<Request>(input);
               if(i==0 && r.stream){
                  if(r.op!="history"||r.move!="peek")throw new Exception("unsafe");
                  name=r.name;lease=r.lease;provider=r.provider;paging=r.allowPaging;expand=r.allowExpand && r.allowPaging;
               }
               if(i>0&&((r.allowPaging&&!paging)||(r.allowExpand&&!expand)||!r.stream||r.op!="history"||r.name!=name||r.lease!=lease||r.provider!=provider))
                   throw new Exception("unsafe");
               Console.WriteLine(json.Serialize(Read(r)));
               if(!r.stream)break;
            }
        }catch(Exception e){
            var known=new[]{"missing","multiple","changed","version","minimized","noSize","unsafe","layout","blank","language","ocr","foreground","unsupported","focus"};
            Console.WriteLine(json.Serialize(new {ok=false,code=known.Contains(e.Message)?e.Message:"unknown"}));
        }finally{if(local!=null)local.Dispose();}
    }
}
