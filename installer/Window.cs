// The menu's window: the menu's page up to its very edges, with the page's own title bar. The page is
// shown by the WebView2 runtime, which is a part of Windows 11 and of Edge.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

/// <summary>The parts of WebView2's interfaces that the window needs, each up to the last of them.</summary>
public static class Web
{
    [StructLayout(LayoutKind.Sequential)]
    public struct Rect { public int Left, Top, Right, Bottom; }

    [ComImport, Guid("4E8A3389-C9D8-4BD2-B6B5-124FEE6CC14D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IEnvironmentDone { void Invoke(int error, IEnvironment environment); }

    [ComImport, Guid("6C4819F3-C9B7-4260-8127-C9F5BDE7F68C"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IControllerDone { void Invoke(int error, IController controller); }

    [ComImport, Guid("57213F19-00E6-49FA-8E07-898EA01ECBD2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IMessageHandler { void Invoke(IntPtr sender, IMessage message); }

    [ComImport, Guid("0F99A40C-E962-4207-9E92-E3D542EFF849"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IMessage
    {
        [return: MarshalAs(UnmanagedType.LPWStr)] string Source();
        [return: MarshalAs(UnmanagedType.LPWStr)] string Json();
        [return: MarshalAs(UnmanagedType.LPWStr)] string Text();
    }

    [ComImport, Guid("D4C185FE-C81C-4989-97AF-2D3FA7AB5651"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface INewWindowHandler { void Invoke(IntPtr sender, INewWindow asked); }

    [ComImport, Guid("34ACB11C-FC37-4418-9132-F9C21D1EAFB9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface INewWindow
    {
        [return: MarshalAs(UnmanagedType.LPWStr)] string Uri();
        void SetNewWindow(IntPtr view);
        IntPtr GetNewWindow();
        void SetHandled(int handled);
    }

    [ComImport, Guid("79E0AEA4-990B-42D9-AA1D-0FCC2E5BC7F1"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IFailedHandler { void Invoke(IntPtr sender, IntPtr args); }

    [ComImport, Guid("B96D755E-0319-4E92-A296-23436F46A1FC"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IEnvironment { void CreateController(IntPtr window, IControllerDone done); }

    [ComImport, Guid("4D00C0D1-9434-4EB6-8078-8697A560334F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IController
    {
        int GetVisible();
        void SetVisible(int visible);
        Rect GetBounds();
        void SetBounds(Rect bounds);
        void _4(); void _5(); void _6(); void _7(); void _8();
        void MoveFocus(int reason);
        void _10(); void _11(); void _12(); void _13(); void _14(); void _15(); void _16(); void _17(); void _18(); void _19();
        void NotifyMoved();
        void Close();
        IView GetView();
    }

    [ComImport, Guid("76ECEACB-0462-4D94-AC83-423A6793775E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IView
    {
        ISettings GetSettings();
        void _1();
        void Navigate([MarshalAs(UnmanagedType.LPWStr)] string url);
        void _3(); void _4(); void _5(); void _6(); void _7(); void _8(); void _9(); void _10(); void _11(); void _12();
        void _13(); void _14(); void _15(); void _16(); void _17(); void _18(); void _19(); void _20(); void _21();
        void AddProcessFailed(IFailedHandler handler, out long token);
        void _23(); void _24(); void _25(); void _26(); void _27(); void _28(); void _29();
        void PostText([MarshalAs(UnmanagedType.LPWStr)] string text);
        void AddMessage(IMessageHandler handler, out long token);
        void _32(); void _33(); void _34(); void _35(); void _36(); void _37(); void _38(); void _39(); void _40();
        void AddNewWindow(INewWindowHandler handler, out long token);
    }

    [ComImport, Guid("E562E4F0-D7FA-43AC-8D71-C05150499F00"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface ISettings
    {
        void _0(); void _1(); void _2(); void _3(); void _4(); void _5(); void _6();
        void SetStatusBar(int enabled);
        void _8();
        void SetDevTools(int enabled);
        void _10();
        void SetContextMenus(int enabled);
        void _12(); void _13(); void _14();
        void SetZoomControl(int enabled);
    }

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    delegate int Create(
        [MarshalAs(UnmanagedType.I1)] bool checkRunning, int kind,
        [MarshalAs(UnmanagedType.LPWStr)] string data, IntPtr options, IEnvironmentDone done);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr LoadLibraryEx(string file, IntPtr zero, uint flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Ansi)]
    static extern IntPtr GetProcAddress(IntPtr module, string name);

    /// <summary>The runtime's library, or null where there is no runtime.</summary>
    static string Library()
    {
        const string key = @"Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
        foreach (RegistryHive hive in new[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser })
        {
            using (RegistryKey root = RegistryKey.OpenBaseKey(hive, RegistryView.Registry32))
            using (RegistryKey found = root.OpenSubKey(key))
            {
                if (found == null) continue;
                string folder = found.GetValue("location") as string, version = found.GetValue("pv") as string;
                if (folder == null || version == null) continue;
                string file = Path.Combine(folder, version, @"EBWebView\x64\EmbeddedBrowserWebView.dll");
                if (File.Exists(file)) return file;
            }
        }
        return null;
    }

    /// <summary>Starts the runtime, which calls back later. Returns whether there is one.</summary>
    public static bool Start(string data, IEnvironmentDone done)
    {
        const uint besideTheLibrary = 0x8; // LOAD_WITH_ALTERED_SEARCH_PATH
        string file = Library();
        IntPtr module = file == null ? IntPtr.Zero : LoadLibraryEx(file, IntPtr.Zero, besideTheLibrary);
        if (module == IntPtr.Zero) return false;
        IntPtr at = GetProcAddress(module, "CreateWebViewEnvironmentWithOptionsInternal");
        if (at == IntPtr.Zero) return false;
        var create = (Create)Marshal.GetDelegateForFunctionPointer(at, typeof(Create));
        return create(true, 0, data, IntPtr.Zero, done) >= 0;
    }
}

public class MenuWindow : Form, Web.IEnvironmentDone, Web.IControllerDone, Web.IMessageHandler, Web.INewWindowHandler,
    Web.IFailedHandler
{
    /// <summary>What the program ends with if the page can't be shown here, for the menu to show it another way.</summary>
    public const int NoRuntime = 3;

    const int WM_SIZE = 5, WM_ACTIVATE = 6, WM_GETMINMAXINFO = 0x24, WM_NCCALCSIZE = 0x83, WM_NCLBUTTONDOWN = 0xa1,
        WM_EXITSIZEMOVE = 0x232, WM_DPICHANGED = 0x2e0;

    [StructLayout(LayoutKind.Sequential)]
    struct Placement
    {
        public int Length, Flags, Show, MinX, MinY, MaxX, MaxY;
        public Web.Rect Normal;
    }

    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern int GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] static extern int GetSystemMetricsForDpi(int which, int dpi);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr window);
    [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr window, ref Placement placement);
    [DllImport("user32.dll")] static extern bool SetWindowPlacement(IntPtr window, ref Placement placement);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, int flags);
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, int message, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window, int how);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window, int which, ref int value, int size);

    readonly string url, data, placeFile;
    Web.IController controller;
    Web.IView view;
    DateTime pressed;
    Point pressedAt;

    /// <summary>Shows the page until its window is closed. Returns the program's exit code.</summary>
    public static int Open(string url, string data, string color)
    {
        if (!url.StartsWith("http://127.0.0.1:", StringComparison.Ordinal)) return 1;
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } // Sharp on every display.
        catch (EntryPointNotFoundException) { return NoRuntime; } // An early Windows 10.
        // Once is enough: the window that is there comes to the front.
        bool first;
        string id = Path.GetFullPath(data).ToLowerInvariant().Replace('\\', '/');
        using (new Mutex(true, "Better StarCraft Remastered " + id, out first))
        {
            if (!first && ToFront()) return 0;
            using (var window = new MenuWindow(url, data, color))
            {
                Application.Run(window);
                return window.failed ? NoRuntime : 0;
            }
        }
    }

    static bool ToFront()
    {
        using (Process own = Process.GetCurrentProcess())
        {
            foreach (Process x in Process.GetProcessesByName(own.ProcessName))
            {
                if (x.Id == own.Id || x.MainWindowHandle == IntPtr.Zero) continue;
                if (IsIconic(x.MainWindowHandle)) ShowWindowAsync(x.MainWindowHandle, 9);
                SetForegroundWindow(x.MainWindowHandle);
                return true;
            }
        }
        return false;
    }

    bool failed;

    MenuWindow(string url, string data, string color)
    {
        this.url = url;
        this.data = data;
        placeFile = Path.Combine(data, "window.txt");
        Directory.CreateDirectory(data);
        Text = "Better StarCraft Remastered";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleMode = AutoScaleMode.None;
        StartPosition = FormStartPosition.Manual;
        SetColor(color);
        // Before the page is there, instead of white.
        Environment.SetEnvironmentVariable("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", "FF" + color.TrimStart('#'));
        WatchParent();
    }

    /// <summary>The menu keeps this program's input open for as long as it runs. No page works without it.</summary>
    void WatchParent()
    {
        Stream input = Console.OpenStandardInput();
        if (input == Stream.Null) return;
        var watch = new Thread(delegate()
        {
            try { while (input.ReadByte() >= 0) { } }
            catch (IOException) { }
            try { BeginInvoke((Action)Close); }
            catch (InvalidOperationException) { } // Closed already.
        });
        watch.IsBackground = true;
        Shown += delegate { watch.Start(); };
    }

    void SetColor(string color)
    {
        try { BackColor = ColorTranslator.FromHtml(color); }
        catch (Exception) { return; }
        if (!IsHandleCreated) return;
        int dark = BackColor.GetBrightness() < 0.5 ? 1 : 0;
        DwmSetWindowAttribute(Handle, 20, ref dark, 4);
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        SetColor(ColorTranslator.ToHtml(BackColor));
        PlaceWindow();
        const int frameChangedOnly = 0x20 | 0x10 | 4 | 2 | 1;
        SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, frameChangedOnly);
        if (!Web.Start(Path.Combine(data, "page"), this)) Fail();
    }

    void Fail()
    {
        failed = true;
        BeginInvoke((Action)Close);
    }

    // Where the window was when it was last closed, or the middle of the main display.
    void PlaceWindow()
    {
        var place = new Placement { Length = Marshal.SizeOf(typeof(Placement)), Show = 1 };
        try
        {
            string[] saved = File.ReadAllText(placeFile).Split(' ');
            var at = new int[5];
            for (int i = 0; i < 5; i++) at[i] = int.Parse(saved[i]);
            var area = Rectangle.FromLTRB(at[0], at[1], at[2], at[3]);
            // Its display can be gone, and enough of it has to be in sight to take hold of it.
            foreach (Screen screen in Screen.AllScreens)
            {
                Rectangle seen = Rectangle.Intersect(screen.WorkingArea, new Rectangle(area.Left, area.Top, area.Width, 48));
                if (area.Width < 200 || area.Height < 200 || seen.Width < 120 || seen.Height < 24) continue;
                place.Normal = new Web.Rect { Left = at[0], Top = at[1], Right = at[2], Bottom = at[3] };
                place.Show = at[4] != 0 ? 3 : 1;
                WindowState = at[4] != 0 ? FormWindowState.Maximized : FormWindowState.Normal;
                SetWindowPlacement(Handle, ref place);
                return;
            }
        }
        catch (Exception) { } // Never saved, or not as it should be.
        Rectangle work = Screen.PrimaryScreen.WorkingArea;
        float unit = GetDpiForWindow(Handle) / 96f;
        int width = Math.Min((int)(1240 * unit), work.Width), height = Math.Min((int)(820 * unit), work.Height);
        SetWindowPos(Handle, IntPtr.Zero, work.Left + (work.Width - width) / 2, work.Top + (work.Height - height) / 2, width, height, 4);
    }

    void SavePlace()
    {
        var place = new Placement { Length = Marshal.SizeOf(typeof(Placement)) };
        if (!IsHandleCreated || !GetWindowPlacement(Handle, ref place)) return;
        // Minimized from the whole display goes back to that.
        bool whole = place.Show == 3 || (place.Show == 2 && (place.Flags & 2) != 0);
        try
        {
            File.WriteAllText(placeFile, string.Join(" ", place.Normal.Left, place.Normal.Top, place.Normal.Right,
                place.Normal.Bottom, whole ? 1 : 0));
        }
        catch (Exception) { } // It opens elsewhere the next time.
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        base.OnFormClosing(e);
        SavePlace();
        if (controller != null) controller.Close();
        controller = null;
        view = null;
    }

    void Web.IEnvironmentDone.Invoke(int error, Web.IEnvironment environment)
    {
        if (error < 0 || environment == null) Fail();
        else if (!IsDisposed) environment.CreateController(Handle, this);
    }

    void Web.IControllerDone.Invoke(int error, Web.IController made)
    {
        if (error < 0 || made == null) { Fail(); return; }
        controller = made;
        view = made.GetView();
        Web.ISettings settings = view.GetSettings();
        settings.SetStatusBar(0);
        settings.SetContextMenus(0);
        settings.SetDevTools(0);
        settings.SetZoomControl(0);
        long token;
        view.AddMessage(this, out token);
        view.AddNewWindow(this, out token);
        view.AddProcessFailed(this, out token);
        FillWindow();
        made.SetVisible(1);
        view.Navigate(url);
        if (ContainsFocus) made.MoveFocus(0);
    }

    // The page's own programs ended: those of a page that only redraws come back by themselves.
    void Web.IFailedHandler.Invoke(IntPtr sender, IntPtr args)
    {
        BeginInvoke((Action)delegate { try { if (view != null) view.Navigate(url); } catch (COMException) { Fail(); } });
    }

    void Web.INewWindowHandler.Invoke(IntPtr sender, Web.INewWindow asked)
    {
        asked.SetHandled(1);
        string to = asked.Uri();
        if (to.StartsWith("https://", StringComparison.Ordinal)) Process.Start(to);
    }

    void Web.IMessageHandler.Invoke(IntPtr sender, Web.IMessage message)
    {
        string text = message.Text();
        if (text.StartsWith("color ", StringComparison.Ordinal)) SetColor(text.Substring(6));
        else if (text == "ready") Tell();
        else if (text == "minimize") WindowState = FormWindowState.Minimized;
        else if (text == "maximize") SwitchSize();
        else if (text == "close") BeginInvoke((Action)Close);
        else if (text == "drag")
        {
            // Windows moves the window from here on, so the page doesn't see a second press.
            Point at = Cursor.Position;
            Size near = SystemInformation.DoubleClickSize;
            bool again = (DateTime.UtcNow - pressed).TotalMilliseconds < SystemInformation.DoubleClickTime
                && Math.Abs(at.X - pressedAt.X) <= near.Width && Math.Abs(at.Y - pressedAt.Y) <= near.Height;
            pressed = again ? DateTime.MinValue : DateTime.UtcNow;
            pressedAt = at;
            if (again) SwitchSize();
            else Grab(2); // HTCAPTION
        }
        else if (text == "top") Grab(12); // HTTOP
    }

    void SwitchSize()
    {
        WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
    }

    void Grab(int part)
    {
        Point at = Cursor.Position;
        ReleaseCapture();
        PostMessage(Handle, WM_NCLBUTTONDOWN, new IntPtr(part), new IntPtr((at.Y << 16) | (at.X & 0xffff)));
    }

    /// <summary>Tells the page what its title bar has to show.</summary>
    void Tell()
    {
        if (view == null) return;
        try { view.PostText((WindowState == FormWindowState.Maximized ? "whole " : "part ") + (ActiveForm == this ? "active" : "inactive")); }
        catch (COMException) { }
    }

    void FillWindow()
    {
        if (controller == null) return;
        bool shown = WindowState != FormWindowState.Minimized;
        controller.SetVisible(shown ? 1 : 0);
        if (shown) controller.SetBounds(new Web.Rect { Right = ClientSize.Width, Bottom = ClientSize.Height });
        Tell();
    }

    // Windows Forms puts a window that was maximized back by itself too, and counts a title bar in.
    protected override void SetBoundsCore(int x, int y, int width, int height, BoundsSpecified which)
    {
        if (!IsHandleCreated) base.SetBoundsCore(x, y, width, height, which);
    }

    protected override void OnActivated(EventArgs e)
    {
        base.OnActivated(e);
        if (controller != null && WindowState != FormWindowState.Minimized) controller.MoveFocus(0);
        Tell();
    }

    protected override void OnDeactivate(EventArgs e)
    {
        base.OnDeactivate(e);
        Tell();
    }

    protected override void OnMove(EventArgs e)
    {
        base.OnMove(e);
        if (controller != null) controller.NotifyMoved();
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_NCCALCSIZE && m.WParam != IntPtr.Zero)
        {
            // The page goes up to the upper edge. The other edges stay what the window is resized by.
            int top = Marshal.ReadInt32(m.LParam, 4);
            base.WndProc(ref m);
            if (IsZoomed(Handle))
            {
                // Then the edges are outside of the display.
                int dpi = GetDpiForWindow(Handle);
                top += GetSystemMetricsForDpi(33, dpi) + GetSystemMetricsForDpi(92, dpi);
            }
            Marshal.WriteInt32(m.LParam, 4, top);
            m.Result = IntPtr.Zero;
            return;
        }
        if (m.Msg == WM_DPICHANGED)
        {
            var to = (Web.Rect)Marshal.PtrToStructure(m.LParam, typeof(Web.Rect));
            SetWindowPos(Handle, IntPtr.Zero, to.Left, to.Top, to.Right - to.Left, to.Bottom - to.Top, 0x14);
            return;
        }
        base.WndProc(ref m);
        if (m.Msg == WM_GETMINMAXINFO)
        {
            float unit = GetDpiForWindow(Handle) / 96f;
            Marshal.WriteInt32(m.LParam, 24, (int)(720 * unit));
            Marshal.WriteInt32(m.LParam, 28, (int)(520 * unit));
        }
        else if (m.Msg == WM_SIZE) FillWindow();
        else if (m.Msg == WM_EXITSIZEMOVE) SavePlace();
    }
}
