# DeepSeek Moe - tiny window probe helper (v1.17.0)
# Keeps a hidden PowerShell process alive and answers line commands on stdin:
#   AT <x> <y> <excludePid>   -> topmost visible window under the physical point
#   RECTS <hwnd,hwnd,...>     -> current on-screen rects of the given windows
#   QUIT
# Each answer is one JSON line on stdout. Used only while pixel companions are
# around, so they can stand on top of browser tabs and other open windows.
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch { }

$source = @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class MoeWinProbe {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
  [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] private static extern int GetWindowLong(IntPtr h, int idx);
  [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT r, int size);
  [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int val, int size);
  [DllImport("shcore.dll")] private static extern int SetProcessDpiAwareness(int value);
  [DllImport("user32.dll")] private static extern bool SetProcessDPIAware();

  private static readonly HashSet<string> Blocked = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
    "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd",
    "Windows.UI.Core.CoreWindow", "ApplicationManager_DesktopShellWindow",
    "MultitaskingViewFrame", "ForegroundStaging", "XamlExplorerHostIslandWindow",
    "TaskListThumbnailWnd", "Shell_InputSwitchTopLevelWindow", "NativeHWNDHost",
    "EdgeUiInputTopWndClass", "AutoSuggestDropdown", "DV2ControlHost", "SysShadow",
    "tooltips_class32", "#32768", "MSCTFIME UI", "IME", "TaskListOverlayWnd",
    "Windows.Internal.Shell.TabProxyWindow", "LockScreenBackstopFrame"
  };

  private static int gx, gy, gExcludePid;
  private static IntPtr gFound = IntPtr.Zero;
  private static RECT gFoundRect;
  private static string gFoundCls = "";
  private static string gFoundTitle = "";

  public static void InitDpi() {
    try { SetProcessDpiAwareness(2); return; } catch { }
    try { SetProcessDpiAwareness(1); return; } catch { }
    try { SetProcessDPIAware(); } catch { }
  }

  private static string ClassOf(IntPtr h) {
    StringBuilder sb = new StringBuilder(256);
    GetClassName(h, sb, sb.Capacity);
    return sb.ToString();
  }
  private static string TitleOf(IntPtr h) {
    StringBuilder sb = new StringBuilder(512);
    GetWindowText(h, sb, sb.Capacity);
    return sb.ToString().Trim();
  }
  private static bool IsCloaked(IntPtr h) {
    try {
      int v;
      if (DwmGetWindowAttribute(h, 14, out v, 4) == 0 && v != 0) return true;
    } catch { }
    return false;
  }
  private static bool VisualRect(IntPtr h, out RECT r) {
    r = new RECT();
    try {
      RECT d;
      int hr = DwmGetWindowAttribute(h, 9, out d, Marshal.SizeOf(typeof(RECT)));
      if (hr == 0 && d.Right - d.Left > 0 && d.Bottom - d.Top > 0) { r = d; return true; }
    } catch { }
    try {
      if (GetWindowRect(h, out r) && r.Right - r.Left > 0 && r.Bottom - r.Top > 0) return true;
    } catch { }
    return false;
  }
  private static string Esc(string s) {
    if (s == null) return "";
    StringBuilder sb = new StringBuilder(s.Length + 8);
    for (int i = 0; i < s.Length; i++) {
      char c = s[i];
      if (c == '\\' || c == '"') { sb.Append('\\'); sb.Append(c); }
      else if (c == '\n' || c == '\r' || c == '\t') sb.Append(' ');
      else if (c < 32) { }
      else sb.Append(c);
    }
    return sb.ToString();
  }
  private static bool FindProc(IntPtr h, IntPtr lParam) {
    if (!IsWindowVisible(h) || IsIconic(h)) return true;
    uint pid;
    GetWindowThreadProcessId(h, out pid);
    if ((int)pid == gExcludePid) return true;
    if (IsCloaked(h)) return true;
    string cls = ClassOf(h);
    if (Blocked.Contains(cls)) return true;
    IntPtr owner = GetWindow(h, 4);            // GW_OWNER
    int ex = GetWindowLong(h, -20);            // GWL_EXSTYLE
    bool appWin = (ex & 0x40000) != 0;         // WS_EX_APPWINDOW
    bool tool = (ex & 0x80) != 0;              // WS_EX_TOOLWINDOW
    if (owner != IntPtr.Zero && !appWin) return true;
    if (tool && !appWin) return true;
    RECT r;
    if (!VisualRect(h, out r)) return true;
    if (r.Right - r.Left < 120 || r.Bottom - r.Top < 60) return true;
    if (gx < r.Left || gx >= r.Right || gy < r.Top || gy >= r.Bottom) return true;
    string title = TitleOf(h);
    if (title.Length == 0) return true;
    gFound = h; gFoundRect = r; gFoundCls = cls; gFoundTitle = title;
    return false;
  }

  public static string WindowAt(int x, int y, int excludePid) {
    gx = x; gy = y; gExcludePid = excludePid;
    gFound = IntPtr.Zero; gFoundCls = ""; gFoundTitle = "";
    try { EnumWindows(new EnumWindowsProc(FindProc), IntPtr.Zero); } catch { }
    if (gFound == IntPtr.Zero) return "{\"ok\":false}";
    StringBuilder sb = new StringBuilder();
    sb.Append("{\"ok\":true,\"hwnd\":").Append(gFound.ToInt64());
    sb.Append(",\"left\":").Append(gFoundRect.Left).Append(",\"top\":").Append(gFoundRect.Top);
    sb.Append(",\"right\":").Append(gFoundRect.Right).Append(",\"bottom\":").Append(gFoundRect.Bottom);
    sb.Append(",\"cls\":\"").Append(Esc(gFoundCls)).Append("\",\"title\":\"").Append(Esc(gFoundTitle)).Append("\"}");
    return sb.ToString();
  }

  public static string Rects(string csv) {
    StringBuilder sb = new StringBuilder();
    sb.Append("{\"ok\":true,\"windows\":[");
    bool first = true;
    if (csv != null && csv.Length > 0) {
      string[] parts = csv.Split(',');
      for (int i = 0; i < parts.Length; i++) {
        long v;
        if (!long.TryParse(parts[i].Trim(), out v)) continue;
        IntPtr h = new IntPtr(v);
        bool exists = IsWindow(h);
        bool visible = exists && IsWindowVisible(h) && !IsIconic(h) && !IsCloaked(h);
        RECT r = new RECT();
        bool has = visible && VisualRect(h, out r);
        if (!first) sb.Append(",");
        first = false;
        sb.Append("{\"hwnd\":").Append(v);
        sb.Append(",\"exists\":").Append(exists ? "true" : "false");
        sb.Append(",\"visible\":").Append(has ? "true" : "false");
        if (has) {
          sb.Append(",\"left\":").Append(r.Left).Append(",\"top\":").Append(r.Top);
          sb.Append(",\"right\":").Append(r.Right).Append(",\"bottom\":").Append(r.Bottom);
        }
        sb.Append("}");
      }
    }
    sb.Append("]}");
    return sb.ToString();
  }
}
'@

try {
  Add-Type -TypeDefinition $source -Language CSharp
  [MoeWinProbe]::InitDpi()
} catch {
  [Console]::Out.WriteLine('{"ready":false}')
  [Console]::Out.Flush()
  exit 1
}

[Console]::Out.WriteLine('{"ready":true}')
[Console]::Out.Flush()

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $line = $line.Trim()
  if ($line.Length -eq 0) { continue }
  if ($line -eq 'QUIT') { break }
  try {
    if ($line.StartsWith('AT ')) {
      $p = $line.Split(' ')
      $x = [int]$p[1]; $y = [int]$p[2]; $ex = [int]$p[3]
      [Console]::Out.WriteLine([MoeWinProbe]::WindowAt($x, $y, $ex))
    } elseif ($line.StartsWith('RECTS ')) {
      [Console]::Out.WriteLine([MoeWinProbe]::Rects($line.Substring(6)))
    } else {
      [Console]::Out.WriteLine('{"ok":false,"error":"unknown"}')
    }
  } catch {
    [Console]::Out.WriteLine('{"ok":false,"error":"probe"}')
  }
  [Console]::Out.Flush()
}
