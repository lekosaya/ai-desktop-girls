# DeepSeek Moe - local foreground-app watcher (v1.20.0)
# Keeps a hidden PowerShell process alive while pixel companions are on and the
# "React to what I'm doing" setting is enabled. Every ~2 s it reads ONLY the
# foreground window's process name, description and title - never screenshots,
# keystrokes or window contents - and prints a JSON line when that changes:
#   {"ready":true}
#   {"pid":1234,"proc":"Code","desc":"Visual Studio Code","title":"main.js - ..."}
# No network access, nothing is written to disk. Main classifies the line and
# kills this process when pixel mode stops or the setting is turned off.
param([int]$IntervalMs = 2000)
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch { }

$source = @'
using System;
using System.Text;
using System.Runtime.InteropServices;

public class MoeForegroundApp {
  [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);

  public static string Read() {
    try {
      IntPtr h = GetForegroundWindow();
      if (h == IntPtr.Zero) return "";
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      if (pid == 0) return "";
      StringBuilder sb = new StringBuilder(512);
      GetWindowText(h, sb, sb.Capacity);
      string t = sb.ToString().Replace("\t", " ").Replace("\r", " ").Replace("\n", " ").Trim();
      return pid + "\t" + t;
    } catch { return ""; }
  }
}
'@

try {
  Add-Type -TypeDefinition $source -Language CSharp
} catch {
  [Console]::Out.WriteLine('{"ready":false}')
  [Console]::Out.Flush()
  exit 1
}

if ($IntervalMs -lt 500) { $IntervalMs = 500 }
if ($IntervalMs -gt 10000) { $IntervalMs = 10000 }

[Console]::Out.WriteLine('{"ready":true}')
[Console]::Out.Flush()

$last = ''
while ($true) {
  Start-Sleep -Milliseconds $IntervalMs
  try {
    $line = [MoeForegroundApp]::Read()
    if ([string]::IsNullOrEmpty($line)) { continue }
    $parts = $line.Split("`t", 2)
    $procId = 0
    if (-not [int]::TryParse($parts[0], [ref]$procId)) { continue }
    $title = if ($parts.Length -gt 1) { $parts[1] } else { '' }
    $procName = ''
    $desc = ''
    try {
      $p = Get-Process -Id $procId -ErrorAction Stop
      $procName = $p.ProcessName
      try { $desc = $p.MainModule.FileVersionInfo.FileDescription } catch { }
    } catch { }
    if ([string]::IsNullOrEmpty($procName)) { continue }
    $key = $procName + '|' + $title
    if ($key -eq $last) { continue }
    $last = $key
    $obj = [ordered]@{ pid = $procId; proc = $procName; desc = $desc; title = $title }
    [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
  } catch { }
}
