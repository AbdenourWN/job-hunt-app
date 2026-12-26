# Opens a Windows program on a desktop of its own, which no screen shows, and works its windows: for drive.mjs.
# It reads one JSON command a line and answers each with one line of JSON.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public class Item { public long hwnd; public long parent; public int id; public string cls; public string text; public bool visible; public bool enabled; public bool on; public int x; public int y; public int w; public int h; }
public static class Drive {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Startup { public int cb; public string r; public string desktop; public string title; public int x, y, w, h, cx, cy, fill, flags; public short show, r2; public IntPtr r3, i, o, e; }
  [StructLayout(LayoutKind.Sequential)] struct Made { public IntPtr process, thread; public int pid, tid; }
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int l, t, r, b; }
  delegate bool Each(IntPtr w, IntPtr p);
  [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktop(string name, IntPtr d, IntPtr m, int flags, uint access, IntPtr sa);
  [DllImport("user32", SetLastError = true)] static extern bool SetThreadDesktop(IntPtr d);
  [DllImport("user32")] static extern bool EnumDesktopWindows(IntPtr d, Each f, IntPtr p);
  [DllImport("user32")] static extern bool EnumChildWindows(IntPtr w, Each f, IntPtr p);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder s, int n);
  [DllImport("user32", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")] static extern IntPtr Ask(IntPtr w, int m, IntPtr a, StringBuilder b, int f, int ms, out IntPtr r);
  [DllImport("user32", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")] static extern IntPtr Tell(IntPtr w, int m, IntPtr a, string b, int f, int ms, out IntPtr r);
  [DllImport("user32", EntryPoint = "PostMessageW")] static extern bool Post(IntPtr w, int m, IntPtr a, IntPtr b);
  [DllImport("user32")] static extern int GetDlgCtrlID(IntPtr w);
  [DllImport("user32")] static extern IntPtr GetParent(IntPtr w);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32")] static extern bool IsWindowEnabled(IntPtr w);
  [DllImport("user32")] static extern bool GetWindowRect(IntPtr w, out Rect r);
  [DllImport("user32")] static extern bool PrintWindow(IntPtr w, IntPtr dc, int f);
  [DllImport("user32")] static extern bool SetProcessDPIAware();
  [DllImport("user32")] static extern int GetWindowThreadProcessId(IntPtr w, out int pid);
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string app, StringBuilder line, IntPtr a, IntPtr b, bool inherit, int flags, IntPtr env, string dir, ref Startup s, out Made m);
  [DllImport("kernel32")] static extern int WaitForSingleObject(IntPtr h, int ms);
  [DllImport("kernel32")] static extern bool GetExitCodeProcess(IntPtr h, out int code);
  static IntPtr desk; static string name; static IntPtr started;
  // A thread belongs to one desktop, and only one without windows of its own can move: each question gets a new one.
  static T There<T>(Func<T> f) {
    T got = default(T); Exception bad = null;
    var t = new Thread(() => { try { if (!SetThreadDesktop(desk)) throw new System.ComponentModel.Win32Exception(); got = f(); } catch (Exception e) { bad = e; } });
    t.Start(); t.Join(); if (bad != null) throw bad; return got;
  }
  public static void Open() {
    SetProcessDPIAware();
    name = "JobHuntTest" + System.Diagnostics.Process.GetCurrentProcess().Id;
    desk = CreateDesktop(name, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero);
    if (desk == IntPtr.Zero) throw new System.ComponentModel.Win32Exception();
  }
  public static int Start(string line) {
    var s = new Startup(); s.cb = Marshal.SizeOf(s); s.desktop = name; Made m;
    if (!CreateProcess(null, new StringBuilder(line), IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, null, ref s, out m)) throw new System.ComponentModel.Win32Exception();
    started = m.process; return m.pid;
  }
  /** The first program's exit code, or -1 while it runs. */
  public static int Ended() { int c; if (WaitForSingleObject(started, 0) != 0) return -1; GetExitCodeProcess(started, out c); return c; }
  static Item Look(IntPtr w) {
    var c = new StringBuilder(256); GetClassName(w, c, 256); IntPtr r; var s = new StringBuilder(8192);
    Ask(w, 0x0D, (IntPtr)8192, s, 2, 2000, out r); Rect b; GetWindowRect(w, out b);
    bool button = c.ToString() == "Button"; IntPtr on = IntPtr.Zero; if (button) Ask(w, 0xF0, IntPtr.Zero, null, 2, 2000, out on);
    return new Item { hwnd = (long)w, parent = (long)GetParent(w), id = GetDlgCtrlID(w), cls = c.ToString(), text = s.ToString(), visible = IsWindowVisible(w), enabled = IsWindowEnabled(w), on = on == (IntPtr)1, x = b.l, y = b.t, w = b.r - b.l, h = b.b - b.t };
  }
  public static Item[] Windows() { return There(() => { var all = new List<Item>(); EnumDesktopWindows(desk, (w, p) => { if (IsWindowVisible(w)) { var i = Look(w); if (i.cls == "#32770") all.Add(i); } return true; }, IntPtr.Zero); return all.ToArray(); }); }
  public static Item[] Inside(long win) { return There(() => { var all = new List<Item>(); EnumChildWindows((IntPtr)win, (w, p) => { all.Add(Look(w)); return true; }, IntPtr.Zero); return all.ToArray(); }); }
  /** Ends every program that still has a window here: only this test starts any on this desktop. */
  public static bool EndAll() { return There(() => { EnumDesktopWindows(desk, (w, p) => { int id; GetWindowThreadProcessId(w, out id); if (id != System.Diagnostics.Process.GetCurrentProcess().Id) try { System.Diagnostics.Process.GetProcessById(id).Kill(); } catch {} return true; }, IntPtr.Zero); return true; }); }
  public static bool Click(long w) { return There(() => Post((IntPtr)w, 0xF5, IntPtr.Zero, IntPtr.Zero)); }
  public static bool Close(long w) { return There(() => Post((IntPtr)w, 0x10, IntPtr.Zero, IntPtr.Zero)); }
  public static bool Type(long w, string text) { return There(() => { IntPtr r; Tell((IntPtr)w, 0x0C, IntPtr.Zero, text, 2, 5000, out r); return true; }); }
  public static bool Shot(long win, string file) { return There(() => {
    Rect r; GetWindowRect((IntPtr)win, out r);
    using (var b = new Bitmap(r.r - r.l, r.b - r.t)) { using (var g = Graphics.FromImage(b)) { var dc = g.GetHdc(); PrintWindow((IntPtr)win, dc, 0); g.ReleaseHdc(dc); } b.Save(file, System.Drawing.Imaging.ImageFormat.Png); } return true; }); }
}
'@
[Drive]::Open()
[Console]::Out.WriteLine('"ready"')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $c = $line | ConvertFrom-Json
    $said = switch ($c.do) {
      'start' { [Drive]::Start($c.line) }
      'ended' { [Drive]::Ended() }
      'windows' { , [Drive]::Windows() }
      'inside' { , [Drive]::Inside($c.hwnd) }
      'click' { [Drive]::Click($c.hwnd) }
      'close' { [Drive]::Close($c.hwnd) }
      'type' { [Drive]::Type($c.hwnd, $c.text) }
      'shot' { [Drive]::Shot($c.hwnd, $c.file) }
    }
    [Console]::Out.WriteLine((ConvertTo-Json -InputObject @{ said = $said } -Compress -Depth 4))
  } catch { [Console]::Out.WriteLine((ConvertTo-Json -InputObject @{ why = "$($_.Exception.Message)" } -Compress)) }
}
[void][Drive]::EndAll()
