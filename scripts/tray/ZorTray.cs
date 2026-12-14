using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace ZorSentinelTray
{
    internal static class Program
    {
        private static string _root = ResolveDefaultRoot();
        private static string _url = "http://127.0.0.1:8765/";
        private static NotifyIcon _tray;

        private static string ResolveDefaultRoot()
        {
            try
            {
                string dir = AppDomain.CurrentDomain.BaseDirectory;
                for (int i = 0; i < 6 && !string.IsNullOrEmpty(dir); i++)
                {
                    if (File.Exists(Path.Combine(dir, "START-ZOR.ps1")) || Directory.Exists(Path.Combine(dir, "backend")))
                        return dir.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
                    var parent = Directory.GetParent(dir);
                    dir = parent != null ? parent.FullName : null;
                }
            }
            catch { }
            return AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        }

        [STAThread]
        private static int Main(string[] args)
        {
            bool openWindow = false;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--root" && i + 1 < args.Length) _root = args[++i];
                else if (args[i] == "--url" && i + 1 < args.Length) _url = args[++i];
                else if (args[i] == "--open") openWindow = true;
            }

            bool createdNew;
            using (var mutex = new Mutex(true, @"Local\ZOR_Sentinel_Tray", out createdNew))
            {
                if (!createdNew)
                {
                    if (openWindow) OpenDesktopWindow();
                    return 0;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                Icon appIcon = SystemIcons.Shield;
                try
                {
                    string icoPath = Path.Combine(Path.GetDirectoryName(Application.ExecutablePath), "zor_sentinel.ico");
                    if (File.Exists(icoPath)) appIcon = new Icon(icoPath);
                }
                catch { }

                var menu = new ContextMenuStrip();
                var header = new ToolStripMenuItem("ZOR Sentinel (" + _url.TrimEnd('/') + ")") { Enabled = false };
                var openApp = new ToolStripMenuItem("Open Desktop Window", null, (s, e) => OpenDesktopWindow());
                openApp.Font = new Font(openApp.Font, FontStyle.Bold);
                var openBrowser = new ToolStripMenuItem("Open in Default Browser", null, (s, e) => OpenBrowser());
                var statusItem = new ToolStripMenuItem("Check Collector Status", null, (s, e) => ShowStatusBalloon());
                var quitItem = new ToolStripMenuItem("Stop Monitoring && Quit", null, (s, e) => StopAndExit());

                menu.Items.Add(header);
                menu.Items.Add(new ToolStripSeparator());
                menu.Items.Add(openApp);
                menu.Items.Add(openBrowser);
                menu.Items.Add(statusItem);
                menu.Items.Add(new ToolStripSeparator());
                menu.Items.Add(quitItem);

                _tray = new NotifyIcon
                {
                    Icon = appIcon,
                    Text = "ZOR Sentinel - Hardware Monitor",
                    ContextMenuStrip = menu,
                    Visible = true,
                };
                _tray.DoubleClick += (s, e) => OpenDesktopWindow();

                if (openWindow) OpenDesktopWindow();

                Application.Run();
            }
            return 0;
        }

        private static string FindChromiumAppHost()
        {
            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates =
            {
                @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                @"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
                Path.Combine(localApp, @"Microsoft\Edge\Application\msedge.exe"),
                @"C:\Program Files\Google\Chrome\Application\chrome.exe",
                @"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
                Path.Combine(localApp, @"Google\Chrome\Application\chrome.exe"),
                @"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe",
                Path.Combine(localApp, @"BraveSoftware\Brave-Browser\Application\brave.exe"),
            };
            foreach (string path in candidates)
            {
                if (!string.IsNullOrEmpty(path) && File.Exists(path)) return path;
            }
            return null;
        }

        private static void OpenDesktopWindow()
        {
            try
            {
                string host = FindChromiumAppHost();
                if (!string.IsNullOrEmpty(host))
                {
                    string profileDir = Path.Combine(_root, "data", "app-profile");
                    Directory.CreateDirectory(profileDir);
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = host,
                        Arguments = string.Format("--app=\"{0}\" --user-data-dir=\"{1}\" --window-size=1360,880", _url, profileDir),
                        UseShellExecute = false,
                    });
                    return;
                }
            }
            catch { }
            OpenBrowser();
        }

        private static void OpenBrowser()
        {
            try
            {
                Process.Start(new ProcessStartInfo { FileName = _url, UseShellExecute = true });
            }
            catch { }
        }

        private static void ShowStatusBalloon()
        {
            Task.Run(() =>
            {
                string msg;
                ToolTipIcon icon = ToolTipIcon.Info;
                try
                {
                    using (var client = new WebClient())
                    {
                        string healthUrl = _url.TrimEnd('/') + "/api/v1/health";
                        string json = client.DownloadString(healthUrl);
                        bool ready = json.Contains("\"collectors_ready\":true") || json.Contains("\"collectors_ready\": true");
                        msg = ready
                            ? "Backend online and collectors active at " + _url
                            : "Backend responding; collectors initializing at " + _url;
                    }
                }
                catch
                {
                    icon = ToolTipIcon.Warning;
                    msg = "Backend is currently offline (" + _url + ").";
                }
                try { _tray.ShowBalloonTip(3500, "ZOR Sentinel", msg, icon); } catch { }
            });
        }

        private static void StopAndExit()
        {
            try
            {
                if (_tray != null) _tray.Visible = false;
                string rootStop = Path.Combine(_root, "STOP-ZOR.ps1");
                string legacyStop = Path.Combine(_root, "scripts", "stop.ps1");
                string stopArgs = File.Exists(rootStop)
                    ? string.Format("-NoProfile -ExecutionPolicy Bypass -File \"{0}\" -SkipTray", rootStop)
                    : File.Exists(legacyStop)
                        ? string.Format("-NoProfile -ExecutionPolicy Bypass -File \"{0}\"", legacyStop)
                        : null;
                if (stopArgs != null)
                {
                    var p = Process.Start(new ProcessStartInfo
                    {
                        FileName = "powershell.exe",
                        Arguments = stopArgs,
                        WindowStyle = ProcessWindowStyle.Hidden,
                        CreateNoWindow = true,
                        UseShellExecute = false,
                    });
                    if (p != null) p.WaitForExit(15000);
                }
            }
            catch { }
            try { if (_tray != null) _tray.Dispose(); } catch { }
            Application.Exit();
        }
    }
}
