using System;
using System.Runtime.InteropServices;
using System.Threading;
using Rect=System.Drawing.Rectangle;

internal static class GroupPaging {
    [StructLayout(LayoutKind.Sequential)] struct ClientPoint {public int x,y;}
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr hwnd,ref ClientPoint point);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(
        IntPtr hwnd,uint message,UIntPtr delta,IntPtr coords,uint flags,uint timeout,out UIntPtr result);
    // Consent is per run. There is no general message, point, handle or key API.
    internal static void Step(GroupWindow.Target target,Reader.Request request,Rect pane,IntPtr focus) {
        if(request.op!="history" || !request.allowPaging || request.route!="window" ||
           request.lease!=target.token || (request.move!="older" && request.move!="latest"))
            throw new Exception("unsafe");
        // A single notch is about 75 logical pixels on the supported client.
        // Several small messages avoid the client's cap for large deltas.
        int count=request.move=="older"?Math.Max(1,Math.Min(5,
                (int)(pane.Height*96.0/target.dpi*.66/94))):(request.shortStep?2:24);
        int notches=request.move=="latest"?-1:1;
        var pos=new ClientPoint{x=pane.Left+pane.Width/2,y=pane.Top+pane.Height/2};
        if(!ClientToScreen(target.handle,ref pos) ||
           pos.x<short.MinValue || pos.y<short.MinValue || pos.x>short.MaxValue || pos.y>short.MaxValue)
            throw new Exception("layout");
        for(int index=0;index<count;index++) {
            GroupWindow.CheckStep(request.name,target);
            if(focus==target.handle||target.handle==GroupWindow.GetForegroundWindow())throw new Exception("foreground");
            var check=new ClientPoint{x=pane.Left+pane.Width/2,y=pane.Top+pane.Height/2};
            if(!ClientToScreen(target.handle,ref check)||check.x!=pos.x||check.y!=pos.y)
                throw new Exception("changed");
            UIntPtr ignored;
            // WM_MOUSEWHEEL, SMTO_ERRORONEXIT | SMTO_ABORTIFHUNG | SMTO_BLOCK
            if(SendMessageTimeout(target.handle,0x020A,new UIntPtr(unchecked((uint)(notches*120<<16))),
               new IntPtr((pos.y<<16)|(pos.x&0xffff)),0x23,800,out ignored)==IntPtr.Zero)
                throw new Exception("unsupported");
            Thread.Sleep(request.move=="older"?30:6);
        }
        Thread.Sleep(160);
    }
}
