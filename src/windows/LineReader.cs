using System;
using System.Diagnostics;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Linq;
using System.Text;
using Windows.AI.MachineLearning;

// The OS finds the lines. Run the local Chinese recognizer only on these
// rectangles. The model path is fixed at build time and never supplied by a message.
internal sealed class LineReader : IDisposable {
    readonly LearningModel model;
    readonly LearningModelSession session;
    readonly string[] alphabet;
    readonly Stopwatch elapsed=Stopwatch.StartNew();
    internal static LineReader TryOpen(){
        try {return new LineReader();} catch {return null;}
    }
    LineReader() {
        var path=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"ch_PP-OCRv4_rec_infer.onnx");
        model=LearningModel.LoadFromFilePath(path);
        alphabet=("\n"+model.Metadata["character"]+"\n ").Split('\n');
        if(alphabet.Length!=6625) throw new InvalidDataException();
        session=new LearningModelSession(model,new LearningModelDevice(LearningModelDeviceKind.Cpu));
    }
    // The same line frequently occurs in two successive overlapping frames.
    // Limit this cache to one helper process (one authorized sync).
    readonly System.Collections.Generic.Dictionary<string, Tuple<string,double>> cache=
        new System.Collections.Generic.Dictionary<string, Tuple<string,double>>();
    internal void BeginFrame(){ elapsed.Restart(); }
    internal string Read(Bitmap source, Rectangle rc, string fallback, out double confidence){
        confidence=-1;
        if(rc.Width<=0||rc.Height<=0)return fallback;
        var bounds=Rectangle.Intersect(rc,new Rectangle(Point.Empty,source.Size));
        if(bounds.Width<=0||bounds.Height<=0)return fallback;
        string key;
        using(var slice=source.Clone(bounds, PixelFormat.Format32bppRgb))
        using(var sha=System.Security.Cryptography.SHA256.Create()){
           key=bounds.Width+"-"+bounds.Height+"-"+Convert.ToBase64String(sha.ComputeHash(GroupWindow.Pixels(slice)));
        }
        Tuple<string,double> match;
        if(cache.TryGetValue(key,out match)){confidence=match.Item2;return match.Item1;}
        var text=Infer(source,rc,fallback,out confidence);
        if(cache.Count>256)cache.Clear();
        if(confidence>=0.72 && text.Length>0)cache[key]=Tuple.Create(text,confidence);
        return text;
    }
    string Infer(Bitmap source, Rectangle rc, string fallback, out double confidence){
        confidence=-1;
        if(elapsed.ElapsedMilliseconds>5500 || rc.Height<7 || rc.Width<12 || rc.Width>rc.Height*60)return fallback;
        try {
            int margin=Math.Max(1,(int)Math.Round(rc.Height*0.11));
            rc.Inflate(margin,margin);
            rc.Intersect(new Rectangle(Point.Empty,source.Size));
            int scaled=(int)Math.Ceiling(rc.Width*48.0/rc.Height);
            int w=Math.Max(320,((scaled+31)/32)*32), n=48*w;
            var data=new float[3*n];
            using(var b=new Bitmap(scaled,48,PixelFormat.Format32bppRgb)){
                using(var g=Graphics.FromImage(b)){
                    g.InterpolationMode=InterpolationMode.HighQualityBicubic;
                    g.PixelOffsetMode=PixelOffsetMode.Half;
                    g.DrawImage(source,new Rectangle(0,0,scaled,48),rc,GraphicsUnit.Pixel);
                }
                var px=GroupWindow.Pixels(b);
                for(int y=0;y<48;y++)for(int x=0;x<scaled;x++){
                    int i=(y*scaled+x)*4,j=y*w+x;
                    for(int c=0;c<3;c++)data[j+n*c]=px[i+c]/127.5f-1f;
                }
            }
            var binding=new LearningModelBinding(session);
            using(var input=TensorFloat.CreateFromArray(new long[]{1,3,48,w},data)){
                binding.Bind(model.InputFeatures[0].Name,input);
                using(var output=(TensorFloat)session.Evaluate(binding,"").Outputs[model.OutputFeatures[0].Name]){
                    var scores=output.GetAsVectorView().ToArray();
                    int count=0,prev=-1;
                    double sum=0;
                    var text=new StringBuilder();
                    for(int offset=0;offset<scores.Length;offset+=alphabet.Length){
                        int best=0;
                        for(int j=1;j<alphabet.Length;j++)if(scores[offset+j]>scores[offset+best])best=j;
                        if(best!=0 && best!=prev){
                            sum+=scores[offset+best];count++;
                            text.Append(alphabet[best]);
                        }
                        prev=best;
                    }
                    if(count==0)return fallback;
                    confidence=Math.Round(sum/count,4);
                    var value=text.ToString().Trim();
                    if(confidence<0.72 || value.Length*2<fallback.Replace(" ","").Length) return fallback;
                    return value;
                }
            }
        }catch{return fallback;}
    }
    public void Dispose(){
        if(session!=null)session.Dispose();
        if(model!=null)model.Dispose();
    }
}
