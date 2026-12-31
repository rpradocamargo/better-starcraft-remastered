// Built twice from this file: with the files of the mod inside it, it is the installer. Without them
// it is what the Start menu opens, which also uninstalls. Nothing here needs an administrator.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle(SmoothMotion.Name)]
[assembly: AssemblyProduct(SmoothMotion.Name)]
[assembly: AssemblyCompany("rpradocamargo")]
[assembly: AssemblyDescription("Smooth motion and modern controls for StarCraft: Remastered. Open source: https://github.com/rpradocamargo/better-starcraft-remastered")]
[assembly: AssemblyCopyright("MIT License")]
[assembly: AssemblyVersion("1.9.4.0")]
[assembly: AssemblyFileVersion("1.9.4.0")]

static class SmoothMotion
{
#if STORE
    public const string Name = "Star Unleashed";
#else
    public const string Name = "Better StarCraft Remastered";
#endif
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\BetterStarCraftRemastered";
    const string Website = "https://github.com/rpradocamargo/better-starcraft-remastered";

    // The same place the launcher looks in.
    static readonly string Root = Path.Combine(Environment.GetEnvironmentVariable("USERPROFILE"), ".sc-smooth-motion");
    static readonly string Node = Path.Combine(Root, "node.exe");
    static readonly string Menu = Path.Combine(Root, @"launcher\menu.mjs");
    static readonly string Program = Path.Combine(Root, Name + ".exe");
    static readonly string Shortcut = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.Programs), Name + ".lnk");

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();

    [STAThread]
    static int Main(string[] args)
    {
        // From the menu, for its window: where the page is, what the window keeps, and the page's color.
        if (args.Length == 4 && args[0] == "--window")
        {
            Application.EnableVisualStyles();
            return MenuWindow.Open(args[1], args[2], args[3]);
        }
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        try
        {
            using (Stream files = Assembly.GetExecutingAssembly().GetManifestResourceStream("files.zip"))
            {
                if (files != null) return Setup(files, Array.IndexOf(args, "--quiet") >= 0);
            }
            if (Array.IndexOf(args, "--uninstall") >= 0) Uninstall();
            else OpenMenu();
            return 0;
        }
        catch (Exception err)
        {
            MessageBox.Show(err.Message, Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    static void OpenMenu()
    {
        // From the Store, the files are where Windows put this program. The installer isn't with them.
        string here = AppDomain.CurrentDomain.BaseDirectory;
        bool store = File.Exists(Path.Combine(here, "AppxManifest.xml"));
        var start = new ProcessStartInfo(store ? Path.Combine(here, "node.exe") : Node,
            "\"" + (store ? Path.Combine(here, @"launcher\menu.mjs") : Menu) + "\"");
        start.UseShellExecute = false;
        start.CreateNoWindow = true;
        start.WorkingDirectory = store ? here : Root;
        Process.Start(start);
    }

    /// <summary>Ends the menu if it is open, as its files can't be replaced while it is.</summary>
    static void CloseMenu()
    {
        if (Process.GetProcessesByName("StarCraft").Length > 0)
            throw new Exception("StarCraft is open. Close it, then try again.");
        End("node", Node);
        End(Name, Program); // Its window, which is this program too.
        // What the menu starts for an online match. It ends with the menu, but maybe not at once.
        foreach (string name in new[] { "link", "relay", "coordinator" })
            End(name, Path.Combine(Root, "online", name + ".exe"));
    }

    static void End(string name, string file)
    {
        foreach (Process process in Process.GetProcessesByName(name))
        {
            try
            {
                if (process.Id == Process.GetCurrentProcess().Id) continue;
                if (!string.Equals(process.MainModule.FileName, file, StringComparison.OrdinalIgnoreCase)) continue;
                process.Kill();
                process.WaitForExit(5000);
            }
            catch (Exception) { } // Another user's, or closed already.
        }
    }

    static int Setup(Stream files, bool quiet)
    {
        if (!Environment.Is64BitOperatingSystem) throw new Exception("This needs a 64-bit Windows.");
        CloseMenu();
        Exception failed = null;
        using (var window = new SetupWindow())
        {
            var work = new Thread(delegate()
            {
                try { Install(files, window); }
                catch (Exception err) { failed = err; }
                window.Finish();
            });
            work.SetApartmentState(ApartmentState.STA);
            if (quiet)
            {
                work.Start();
                work.Join();
            }
            else
            {
                window.Shown += delegate { work.Start(); };
                Application.Run(window);
                work.Join();
            }
        }
        if (failed != null) throw failed;
        if (!quiet) OpenMenu();
        return 0;
    }

    static void Install(Stream files, SetupWindow window)
    {
        string root = Path.GetFullPath(Root) + Path.DirectorySeparatorChar;
        long done = 0, total = 0;
        using (var zip = new ZipArchive(files, ZipArchiveMode.Read))
        {
            foreach (ZipArchiveEntry entry in zip.Entries) total += entry.Length;
            foreach (ZipArchiveEntry entry in zip.Entries)
            {
                string target = Path.GetFullPath(Path.Combine(root, entry.FullName));
                if (entry.Name == "" || !target.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                using (Stream from = entry.Open())
                using (FileStream to = File.Create(target))
                {
                    var part = new byte[1 << 18];
                    int read;
                    while ((read = from.Read(part, 0, part.Length)) > 0)
                    {
                        to.Write(part, 0, read);
                        done += read;
                        window.Progress = (float)done / total;
                    }
                }
            }
        }

        // Of earlier versions, and not part of this one.
        foreach (string old in new[] { "coop.mjs", "find.mjs" }) File.Delete(Path.Combine(root, "launcher", old));

        var link = (IShellLink)new ShellLink();
        link.SetPath(Program);
        link.SetWorkingDirectory(Root);
        link.SetIconLocation(Program, 0);
        ((IPersistFile)link).Save(Shortcut, true);

        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(UninstallKey))
        {
            key.SetValue("DisplayName", Name);
            key.SetValue("DisplayVersion", Assembly.GetExecutingAssembly().GetName().Version.ToString(3));
            key.SetValue("Publisher", Name + " (open source)");
            key.SetValue("DisplayIcon", Program);
            key.SetValue("InstallLocation", Root);
            key.SetValue("UninstallString", "\"" + Program + "\" --uninstall");
            key.SetValue("URLInfoAbout", Website);
            key.SetValue("NoModify", 1, RegistryValueKind.DWord);
            key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            key.SetValue("EstimatedSize", (int)(total / 1024), RegistryValueKind.DWord);
        }
    }

    static void Uninstall()
    {
        CloseMenu();
        File.Delete(Shortcut);
        Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false);
        // Only a folder that is the mod's.
        if (!File.Exists(Menu)) return;
        // A program that runs can be moved, but not deleted. Windows clears its folder for temporary files.
        try { File.Move(Program, Path.Combine(Path.GetTempPath(), Name + " " + Guid.NewGuid().ToString("N") + ".exe")); }
        catch (IOException) { } // That folder is on another drive.
        for (int left = 10; ; left--)
        {
            try
            {
                Directory.Delete(Root, true);
                return;
            }
            catch (Exception)
            {
                // What the menu's window used may take a moment to close.
                if (left == 0) throw;
                Thread.Sleep(500);
            }
        }
    }
}

/// <summary>Windows' own way to make a shortcut.</summary>
[ComImport, Guid("00021401-0000-0000-C000-000000000046")]
class ShellLink { }

[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
interface IShellLink
{
    void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder file, int size, IntPtr data, uint flags);
    void GetIDList(out IntPtr list);
    void SetIDList(IntPtr list);
    void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder text, int size);
    void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string text);
    void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder folder, int size);
    void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string folder);
    void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder text, int size);
    void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string text);
    void GetHotkey(out short key);
    void SetHotkey(short key);
    void GetShowCmd(out int how);
    void SetShowCmd(int how);
    void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder file, int size, out int index);
    void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string file, int index);
    void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string file, uint reserved);
    void Resolve(IntPtr window, uint flags);
    void SetPath([MarshalAs(UnmanagedType.LPWStr)] string file);
}

/// <summary>Shows how far the installation is, in no language.</summary>
class SetupWindow : Form
{
    static readonly Color Accent = Color.FromArgb(0x5e, 0xe3, 0x8a);
    volatile float progress;
    volatile bool finished;
    readonly float unit;

    public float Progress { set { progress = value; } }

    public SetupWindow()
    {
        using (Graphics g = CreateGraphics()) unit = g.DpiX / 96;
        Text = SmoothMotion.Name;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(0x20, 0x20, 0x20);
        ClientSize = new Size((int)(400 * unit), (int)(240 * unit));
        DoubleBuffered = true;
        var timer = new System.Windows.Forms.Timer { Interval = 16 };
        timer.Tick += delegate
        {
            if (finished) Close();
            else Invalidate();
        };
        timer.Start();
    }

    public void Finish() { finished = true; }

    static GraphicsPath Round(RectangleF at, float radius)
    {
        var path = new GraphicsPath();
        float d = Math.Min(radius * 2, Math.Min(at.Width, at.Height));
        path.AddArc(at.Left, at.Top, d, d, 180, 90);
        path.AddArc(at.Right - d, at.Top, d, d, 270, 90);
        path.AddArc(at.Right - d, at.Bottom - d, d, d, 0, 90);
        path.AddArc(at.Left, at.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
        g.ScaleTransform(unit, unit);
        using (var line = new Pen(Color.FromArgb(0x3d, 0x3d, 0x3d))) g.DrawRectangle(line, 0, 0, 399, 239);
        using (var fill = new SolidBrush(Accent))
        using (GraphicsPath tile = Round(new RectangleF(168, 44, 64, 64), 14)) g.FillPath(fill, tile);
        using (var pen = new Pen(Color.FromArgb(0x0b, 0x26, 0x15), 6))
        {
            pen.StartCap = pen.EndCap = LineCap.Round;
            pen.LineJoin = LineJoin.Round;
            foreach (float y in new[] { 73f, 86f })
                g.DrawLines(pen, new[] { new PointF(184, y), new PointF(200, y - 8), new PointF(216, y) });
        }
        using (var font = new Font("Segoe UI Semibold", 20, GraphicsUnit.Pixel))
        using (var center = new StringFormat { Alignment = StringAlignment.Center })
            g.DrawString(Text, font, Brushes.White, new RectangleF(0, 124, 400, 32), center);
        using (var track = new SolidBrush(Color.FromArgb(0x1f, 255, 255, 255)))
        using (GraphicsPath bar = Round(new RectangleF(72, 184, 256, 6), 3)) g.FillPath(track, bar);
        float width = Math.Max(6, 256 * progress);
        using (var fill = new SolidBrush(Accent))
        using (GraphicsPath bar = Round(new RectangleF(72, 184, width, 6), 3)) g.FillPath(fill, bar);
    }
}
