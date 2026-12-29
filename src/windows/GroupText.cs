using System;
using System.Collections.Generic;
using System.Windows.Automation;
using System.Linq;
using System.Text.RegularExpressions;

internal static class GroupText {
    internal const string FilePrefix="\u0001FILE\u0001";
    static readonly Regex FileExtension=new Regex(@"\.(?:docx?|pdf|xlsx?|pptx?|zip|rar|7z|txt|csv|png|jpe?g|webp)(?=$|[\s\d(（【\[{，,。；;:：)\]】}])",RegexOptions.IgnoreCase|RegexOptions.Compiled);
    static readonly Regex FileSize=new Regex(@"(?<![\d.])\d+(?:[.,]\d+)?\s*(?:B|[KMG]B?)(?=$|[\s)）】\]}，,。；;:：])",RegexOptions.IgnoreCase|RegexOptions.Compiled);
    static readonly Regex FileCue=new Regex(@"(?:文件|附件|大小|下载|打开|查看|KB|MB|GB|活动|通知|志愿|大赛|竞赛|招募|讲座|学分|素拓)",RegexOptions.IgnoreCase|RegexOptions.Compiled);
    internal static bool IsFileCard(AutomationElement item,string text){
        if(String.IsNullOrWhiteSpace(text))return false;
        try {
            var names=new List<string>{text,item.Current.Name??""};
            var descendants=item.FindAll(TreeScope.Descendants,new PropertyCondition(
                AutomationElement.ControlTypeProperty,ControlType.Text));
            for(int i=0;i<descendants.Count&&i<24;i++){
                var name=descendants[i].Current.Name;
                if(!String.IsNullOrWhiteSpace(name))names.Add(name);
            }
            var joined=String.Join("\n",names);
            if(!FileExtension.IsMatch(joined))return false;
            // A plain sentence mentioning PDF is still ordinary text. File
            // cards expose a filename together with a size/action or a
            // separate line, which is the evidence required here.
            return FileSize.IsMatch(joined) || (joined.Contains("\n") && FileCue.IsMatch(joined));
        } catch { return false; }
    }
    // Only read direct message items in a unique, named list of the bound
    // detached window. Normal single-frame reads never move the list.
    internal static AutomationElement ListIn(GroupWindow.Target target){
        try {
            var root=AutomationElement.FromHandle(target.handle);
            var pid=root.Current.ProcessId;
            var lists=root.FindAll(TreeScope.Descendants,new AndCondition(
                new PropertyCondition(AutomationElement.ProcessIdProperty,pid),
                new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.List),
                new OrCondition(new PropertyCondition(AutomationElement.NameProperty,"消息"),
                    new PropertyCondition(AutomationElement.NameProperty,"消息列表"),
                    new PropertyCondition(AutomationElement.NameProperty,"Messages"))));
            if(lists.Count!=1)return null;
            return lists[0];
        }catch{return null;}
    }
    internal static bool Scrollable(AutomationElement list){
        object pattern;
        return list!=null && list.TryGetCurrentPattern(ScrollPattern.Pattern,out pattern)
            && ((ScrollPattern)pattern).Current.VerticallyScrollable;
    }
    internal static void Page(AutomationElement list,string move) {
        if(!Scrollable(list))throw new Exception("unsupported");
        var pattern=(ScrollPattern)list.GetCurrentPattern(ScrollPattern.Pattern);
        if(move=="latest")pattern.SetScrollPercent(ScrollPattern.NoScroll,100);
        else if(move=="older"){
            var info=pattern.Current;
            double size=info.VerticalViewSize;
            if(size>0 && size<100 && info.VerticalScrollPercent>=0){
                double target=Math.Max(0,info.VerticalScrollPercent - 50*size/(100-size));
                pattern.SetScrollPercent(ScrollPattern.NoScroll,target);
            }else pattern.Scroll(ScrollAmount.NoAmount,ScrollAmount.SmallDecrement);
        }else throw new Exception("unsafe");
        System.Threading.Thread.Sleep(360);
    }
    internal static string[] Read(AutomationElement list) {
        if(list==null)return null;
        try {
            var pid=list.Current.ProcessId;
            var items=list.FindAll(TreeScope.Children,new AndCondition(
                new PropertyCondition(AutomationElement.ProcessIdProperty,pid),
                new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.ListItem)));
            var result=new List<string>();
            int chars=0;
            for(int i=Math.Max(0,items.Count-180);i<items.Count;i++){
                var item=items[i];
                if(item.Current.IsPassword)continue;
                object pattern;
                string text=item.TryGetCurrentPattern(TextPattern.Pattern,out pattern)
                    ? ((TextPattern)pattern).DocumentRange.GetText(9001) : item.Current.Name;
                if(string.IsNullOrWhiteSpace(text) || text.Length>9000)continue;
                chars+=text.Length;
                if(chars>250000)return null;
                text=text.Trim();
                result.Add(IsFileCard(item,text) ? FilePrefix+text : text);
            }
            return result.Count>0 ? result.ToArray():null;
        }catch{return null;}
    }
}
