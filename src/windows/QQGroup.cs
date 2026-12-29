using System;
using System.Collections.Generic;
using System.Text;
using System.Security.Cryptography;
using System.Windows.Automation;
using System.Threading;
using System.Linq;
using System.Drawing;
using System.Drawing.Imaging;
using System.Web.Script.Serialization;

// QQ NT does not use the chat name as the HWND title. Match the exact
// accessible header of a detached group, never a hit in a conversation list.
// Names of other controls, the editor, member list and notices are not read.
internal static class QQGroup {
    static PropertyCondition Is(AutomationProperty property,object value){
        return new PropertyCondition(property,value);
    }
    static Condition Class(string name){return Is(AutomationElement.ClassNameProperty,name);}
    static Condition Type(ControlType type){return Is(AutomationElement.ControlTypeProperty,type);}
    static AutomationElement One(AutomationElement root,Condition filter){
        var results=root.FindAll(TreeScope.Descendants,filter);
        return results.Count==1?results[0]:null;
    }
    static AutomationElement List(AutomationElement root){
        return One(root,new AndCondition(Type(ControlType.Group),Is(AutomationElement.AutomationIdProperty,"ml-root")));
    }
    internal static bool Matches(IntPtr hwnd,string name,int dpi){
        try{
            var root=AutomationElement.FromHandle(hwnd);
            var header=One(root,new AndCondition(Type(ControlType.Button),Class("chat-header__contact-name"),
                Is(AutomationElement.NameProperty,name)));
            if(header==null||header.Current.IsOffscreen)return false;
            var r=root.Current.BoundingRectangle;
            var b=header.Current.BoundingRectangle;
            double scale=dpi/96.0;
            if(!r.Contains(b)||b.Left-r.Left>70*scale||b.Top-r.Top>105*scale)return false;
            var area=List(root);
            if(area==null||area.Current.IsOffscreen)return false;
            var box=area.Current.BoundingRectangle;
            return box.Left-r.Left<22*scale && box.Top>=b.Bottom-2 && box.Bottom<=r.Bottom &&
                   box.Width>180*scale && box.Height>60*scale &&
                   One(root,new AndCondition(Type(ControlType.Button),Class("group-notice")))!=null;
        }catch{return false;}
    }
    static AutomationElementCollection Rows(AutomationElement list){
        return list.FindAll(TreeScope.Descendants,new AndCondition(Type(ControlType.Group),Class("message")));
    }
    static string Content(AutomationElement group){
        var parts=group.FindAll(TreeScope.Descendants,Type(ControlType.Text));
        var result=new StringBuilder();
        foreach(AutomationElement part in parts){
            if(part.Current.IsPassword)continue;
            if(result.Length>0)result.Append('\n');
            result.Append(part.Current.Name);
            if(result.Length>9000)break;
        }
        return result.ToString().Trim();
    }
    static bool Expand(AutomationElement row,GroupWindow.Target t,Reader.Request r){
        if(!r.allowExpand||!r.stream||r.op!="history"||r.route!="access"||r.move=="picture")return false;
        try{
            var controls=row.FindAll(TreeScope.Descendants,new OrCondition(Type(ControlType.Button),Type(ControlType.Text)));
            foreach(AutomationElement control in controls){
                var name=(control.Current.Name??"").Trim();
                if(!name.EndsWith("更多",StringComparison.Ordinal))continue;
                object pattern;
                if(!control.TryGetCurrentPattern(InvokePattern.Pattern,out pattern))continue;
                Guard(t,r);
                ((InvokePattern)pattern).Invoke();
                Thread.Sleep(220);
                Guard(t,r);
                return true;
            }
        }catch(Exception e){
            if(e.Message=="foreground"||e.Message=="changed"||e.Message=="unsafe")throw;
        }
        return false;
    }
    static void Guard(GroupWindow.Target t,Reader.Request r){
        if(!t.qq||!r.allowPaging||r.op!="history"||!r.stream||r.route!="access"||t.token!=r.lease)throw new Exception("unsafe");
        if(GroupWindow.GetForegroundWindow()==t.handle)throw new Exception("foreground");
        GroupWindow.Validate(r.name,t);
    }
    static ScrollPattern Pattern(AutomationElement list){
        object p;
        return list.TryGetCurrentPattern(ScrollPattern.Pattern,out p)?(ScrollPattern)p:null;
    }
    static bool AtBottom(ScrollPattern p){
        return p!=null && (!p.Current.VerticallyScrollable||p.Current.VerticalScrollPercent>=99.99999);
    }
    // Only a complete picture inside the same group history can be decoded.
    // UI Automation scrolls this image into view. No click or link invocation.
    static object Photo(AutomationElement image,GroupWindow.Target t,Reader.Request r){
        Guard(t,r);
        object pattern;
        if(image.TryGetCurrentPattern(ScrollItemPattern.Pattern,out pattern)){
            ((ScrollItemPattern)pattern).ScrollIntoView();
            Thread.Sleep(230);
        }
        Guard(t,r);
        var root=AutomationElement.FromHandle(t.handle);
        var panel=List(root);
        var area=panel.Current.BoundingRectangle;
        var client=root.Current.BoundingRectangle;
        var photo=image.Current.BoundingRectangle;
        var empty=new {ok=true,route="access",focusSame=true};
        if(!area.Contains(photo)||photo.Width<60||photo.Width>1200||photo.Height<60||photo.Height>1400)return empty;
        var rect=new Rectangle((int)Math.Round(photo.Left-client.Left),(int)Math.Round(photo.Top-client.Top),
            (int)photo.Width,(int)photo.Height);
        if(rect.X<0||rect.Y<0||rect.Right>t.width||rect.Bottom>t.height)return empty;
        using(var snap=GroupWindow.Capture(r.name,t,r.lease))
        using(var tile=snap.Clone(rect,PixelFormat.Format32bppRgb)){
            Guard(t,r);
            if(image.Current.BoundingRectangle!=photo)return empty;
            return new {ok=true,route="access",focusSame=true,w=rect.Width,h=rect.Height,
                pixels=Convert.ToBase64String(GroupWindow.Pixels(tile))};
        }
    }
    internal static object Read(GroupWindow.Target t,Reader.Request r,IntPtr first){
        var root=AutomationElement.FromHandle(t.handle);
        var list=List(root);
        if(list==null)throw new Exception("layout");
        var pattern=Pattern(list);
        var page=r.op=="history"&&r.allowPaging;
        if(page&&t.handle==first)throw new Exception("foreground");
        var route=page&&pattern!=null?"access":"none";
        if(r.route!=null&&r.route!=route)throw new Exception("changed");
        if(page&&r.move!="peek"&&r.move!="picture"){
            Guard(t,r);
            if(pattern==null)throw new Exception("unsupported");
            if(r.move=="latest"){
                if(!AtBottom(pattern)){
                    pattern.SetScrollPercent(ScrollPattern.NoScroll,100);
                    Thread.Sleep(350);
                }
                Guard(t,r);
                return new {ok=true,focusSame=true,route=route,atBottom=AtBottom(pattern)};
            }
            if(r.move!="older")throw new Exception("unsafe");
            var known=Rows(list);
            if(known.Count==0)throw new Exception("layout");
            object scroller;
            if(known[0].TryGetCurrentPattern(ScrollItemPattern.Pattern,out scroller))
                ((ScrollItemPattern)scroller).ScrollIntoView();
            else GroupText.Page(list,"older");
            Thread.Sleep(300);
            Guard(t,r);
            list=List(root);
            if(list==null)throw new Exception("changed");
        }
        var box=list.Current.BoundingRectangle;
        var rows=Rows(list);
        var messages=new List<string>();
        AutomationElement requested=null;
        int size=0,expanded=0;
        foreach(AutomationElement row in rows){
            if(!page&&!box.IntersectsWith(row.Current.BoundingRectangle))continue;
            if(expanded<12&&Expand(row,t,r))expanded++;
            var parts=row.FindAll(TreeScope.Descendants,Type(ControlType.Group));
            string when="",body="";
            AutomationElement image=null;
            foreach(AutomationElement part in parts){
                var kind=part.Current.ClassName;
                if(kind.StartsWith("message__timestamp "))when=Content(part);
                if(!kind.StartsWith("msg-content-container container--others "))continue;
                body=Content(part);
                if(GroupText.IsFileCard(part,body))body=GroupText.FilePrefix+body;
                image=part.FindFirst(TreeScope.Descendants,Type(ControlType.Image));
                if(image!=null&&!image.Current.ClassName.Contains("pic-element"))image=null;
            }
            if(when.Length>0&&when.Length<34)messages.Add(when);
            if(body.Length>0){
                size+=body.Length;
                if(body.Length>9000||size>250000)throw new Exception("layout");
                messages.Add(body);
            }
            if(image!=null){
                if(r.move=="picture"&&messages.Count==r.pictureIndex&&messages.Count>0&&messages.Last().Length>=12)
                    requested=image;
                messages.Add("[图片]");
            }
        }
        if(messages.Count==0)throw new Exception("layout");
        if(page&&r.move!="peek")Guard(t,r);else GroupWindow.Validate(r.name,t);
        string digest;
        using(var hash=SHA256.Create()){
            digest="qq-"+Convert.ToBase64String(hash.ComputeHash(Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(messages))));
        }
        if(r.move=="picture"){
            if(r.last!=digest||requested==null)return new {ok=true,route=route,focusSame=true};
            return Photo(requested,t,r);
        }
        return new {ok=true,route=route,method="text",same=r.last==digest,digest=digest,messages=r.last==digest?null:messages,expanded,
            focusSame=page?t.handle!=GroupWindow.GetForegroundWindow():first==GroupWindow.GetForegroundWindow()};
    }
}
