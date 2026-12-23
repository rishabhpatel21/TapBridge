import { execFile } from 'child_process';
import type { RunningAppAction } from './appWindows';

export type ScriptRequest = { mode: 'list' } | { mode: RunningAppAction; exePath: string };

export const SCRIPT_TIMEOUT_MS = 8_000;
const SCRIPT_MAX_BYTES = 1024 * 1024;

// ------------------------------------------------------------------------ PowerShell script

/**
 * The only script that ever runs. Values come in through two environment variables:
 * TAPBRIDGE_WIN_MODE (list, focus, close, force_close) and TAPBRIDGE_WIN_EXE (a program path).
 * It acts only on windows whose process has exactly that path. Windows Store apps live inside
 * an ApplicationFrameHost window; the real process is the owner of its CoreWindow child, and
 * the frame host itself is never used.
 */
const CSHARP_SOURCE = `
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public class TBWin {
  public string exe { get; set; }
  public int pid { get; set; }
  public string desc { get; set; }
  public bool iconic { get; set; }
  public bool front { get; set; }
  public bool sizable { get; set; }
  public long hwnd { get; set; }
  public int monitor { get; set; }
}

public class TBMon {
  public string adapter { get; set; }
  public string deviceId { get; set; }
  public bool main { get; set; }
  public int x { get; set; }
  public int y { get; set; }
  public int width { get; set; }
  public int height { get; set; }
}

public class TBSnap {
  public List<TBWin> windows = new List<TBWin>();
  public List<TBMon> screens = new List<TBMon>();
}

[StructLayout(LayoutKind.Sequential)]
public struct TBRect { public int left, top, right, bottom; }

[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct TBMonitorInfo {
  public int cbSize;
  public TBRect rcMonitor;
  public TBRect rcWork;
  public uint dwFlags;
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szDevice;
}

[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct TBDisplayDevice {
  public int cb;
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString;
  public int StateFlags;
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceID;
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey;
}

public static partial class TBW {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  delegate bool MonitorProc(IntPtr monitor, IntPtr dc, ref TBRect rect, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorProc p, IntPtr data);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr monitor, ref TBMonitorInfo info);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplayDevices(string device, uint index, ref TBDisplayDevice dd, uint flags);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll", SetLastError = true)] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int value, int size);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder sb, ref int size);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateProcess(IntPtr h, uint code);

  const uint PROCESS_TERMINATE = 0x0001;
  const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
  const int ERROR_ACCESS_DENIED = 5;
  const uint WM_CLOSE = 0x0010;
  const int SW_RESTORE = 9;
  const byte VK_F24 = 0x87;
  const uint KEYEVENTF_KEYUP = 0x0002;
  const int WaitStepMs = 50;
  const int CloseWaitMs = 2000;
  const int ForceWaitMs = 1000;
  const uint MONITOR_DEFAULTTONEAREST = 2;
  const uint MONITORINFOF_PRIMARY = 1;
  const uint EDD_GET_DEVICE_INTERFACE_NAME = 1;
  const int DPI_PER_MONITOR_AWARE_V2 = -4;
  const int MaxScreens = 16;
  const int GWL_EXSTYLE = -20;
  const int WS_EX_TOOLWINDOW = 0x80;
  const int WS_EX_APPWINDOW = 0x40000;

  static string PathOfHandle(IntPtr handle) {
    var sb = new StringBuilder(1024);
    int size = sb.Capacity;
    return QueryFullProcessImageName(handle, 0, sb, ref size) ? sb.ToString() : null;
  }

  static string PathOfPid(uint pid) {
    IntPtr handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
    if (handle == IntPtr.Zero) return null;
    try { return PathOfHandle(handle); } finally { CloseHandle(handle); }
  }

  static bool SamePath(string a, string b) {
    return a != null && b != null && string.Equals(a, b, StringComparison.OrdinalIgnoreCase);
  }

  static bool IsFrameHost(string exe) {
    return exe != null && exe.EndsWith("\\\\ApplicationFrameHost.exe", StringComparison.OrdinalIgnoreCase);
  }

  static uint CoreWindowPid(IntPtr frame, uint framePid) {
    uint found = 0;
    EnumChildWindows(frame, delegate(IntPtr child, IntPtr l) {
      var cls = new StringBuilder(80);
      GetClassName(child, cls, cls.Capacity);
      if (cls.ToString() != "Windows.UI.Core.CoreWindow") return true;
      uint owner;
      GetWindowThreadProcessId(child, out owner);
      if (owner == framePid) return true;
      found = owner;
      return false;
    }, IntPtr.Zero);
    return found;
  }

  // The program that really owns a window. Zero and null when it cannot be told.
  static string Resolve(IntPtr h, out uint pid) {
    GetWindowThreadProcessId(h, out pid);
    string exe = PathOfPid(pid);
    if (!IsFrameHost(exe)) return exe;
    uint real = CoreWindowPid(h, pid);
    if (real == 0) { pid = 0; return null; }
    pid = real;
    return PathOfPid(real);
  }

  static string Description(string exe) {
    try { return FileVersionInfo.GetVersionInfo(exe).FileDescription ?? ""; } catch { return ""; }
  }

  // Without per monitor DPI awareness Windows reports scaled down sizes (1536x864 for a
  // 1920x1080 screen at 125 percent). Old Windows lacks the entry point: carry on without it.
  static IntPtr UseTruePixels() {
    try { return SetThreadDpiAwarenessContext(new IntPtr(DPI_PER_MONITOR_AWARE_V2)); }
    catch (EntryPointNotFoundException) { return IntPtr.Zero; }
    catch (DllNotFoundException) { return IntPtr.Zero; }
  }

  static void RestoreDpi(IntPtr old) {
    if (old == IntPtr.Zero) return;
    try { SetThreadDpiAwarenessContext(old); } catch { }
  }

  static string MonitorDeviceId(string adapter) {
    var dd = new TBDisplayDevice();
    dd.cb = Marshal.SizeOf(dd);
    return EnumDisplayDevices(adapter, 0, ref dd, EDD_GET_DEVICE_INTERFACE_NAME) ? (dd.DeviceID ?? "") : "";
  }

  // The monitors in the order Windows lists them. A window refers to one by its position here.
  static List<TBMon> Monitors(Dictionary<long, int> byHandle) {
    var list = new List<TBMon>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr monitor, IntPtr dc, ref TBRect r, IntPtr data) {
      if (list.Count >= MaxScreens) return false;
      var info = new TBMonitorInfo();
      info.cbSize = Marshal.SizeOf(info);
      if (!GetMonitorInfo(monitor, ref info)) return true;
      string adapter = info.szDevice ?? "";
      string deviceId = "";
      try { deviceId = MonitorDeviceId(adapter); } catch { }
      byHandle[monitor.ToInt64()] = list.Count;
      list.Add(new TBMon {
        adapter = adapter,
        deviceId = deviceId,
        main = (info.dwFlags & MONITORINFOF_PRIMARY) != 0,
        x = info.rcMonitor.left,
        y = info.rcMonitor.top,
        width = info.rcMonitor.right - info.rcMonitor.left,
        height = info.rcMonitor.bottom - info.rcMonitor.top
      });
      return true;
    }, IntPtr.Zero);
    return list;
  }

  // Windows and screens from one run. If the monitors cannot be read, the windows still come back.
  public static TBSnap Snapshot() {
    var snap = new TBSnap();
    var byHandle = new Dictionary<long, int>();
    IntPtr old = UseTruePixels();
    try {
      try { snap.screens = Monitors(byHandle); } catch { snap.screens = new List<TBMon>(); byHandle.Clear(); }
      snap.windows = List();
      foreach (var w in snap.windows) {
        int index;
        IntPtr monitor = IntPtr.Zero;
        try { monitor = MonitorFromWindow(new IntPtr(w.hwnd), MONITOR_DEFAULTTONEAREST); } catch { }
        w.monitor = byHandle.TryGetValue(monitor.ToInt64(), out index) ? index : -1;
      }
    } finally { RestoreDpi(old); }
    return snap;
  }

  public static List<TBWin> List() {
    var rows = new List<TBWin>();
    var descriptions = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    IntPtr front = GetForegroundWindow();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || GetWindowTextLength(h) == 0) return true;
      int cloaked;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      int ex = GetWindowLong(h, GWL_EXSTYLE);
      bool appWindow = (ex & WS_EX_APPWINDOW) != 0;
      if ((ex & WS_EX_TOOLWINDOW) != 0 && !appWindow) return true;
      if (GetWindow(h, 4) != IntPtr.Zero && !appWindow) return true;
      uint pid;
      string exe = Resolve(h, out pid);
      if (exe == null) return true;
      string desc;
      if (!descriptions.TryGetValue(exe, out desc)) { desc = Description(exe); descriptions[exe] = desc; }
      rows.Add(new TBWin { exe = exe, pid = (int)pid, desc = desc, iconic = IsIconic(h), front = h == front, sizable = (GetWindowLong(h, -16) & 0x40000) != 0, hwnd = h.ToInt64(), monitor = -1 });
      return true;
    }, IntPtr.Zero);
    return rows;
  }

  // Windows lets a process take the foreground only soon after it received input. A tap of F24,
  // a key nothing uses and which opens no menu, counts as that input. The Alt key is not used.
  static void TapSpareKey() {
    keybd_event(VK_F24, 0, 0, UIntPtr.Zero);
    keybd_event(VK_F24, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
  }

  static string Focus(List<TBWin> own, string exe) {
    IntPtr target = new IntPtr(own[0].hwnd);
    if (IsIconic(target)) ShowWindow(target, SW_RESTORE);
    TapSpareKey();
    SetForegroundWindow(target);
    if (GetForegroundWindow() != target) {
      uint fgOwner;
      uint fgThread = GetWindowThreadProcessId(GetForegroundWindow(), out fgOwner);
      uint me = GetCurrentThreadId();
      bool attached = fgThread != 0 && fgThread != me && AttachThreadInput(me, fgThread, true);
      BringWindowToTop(target);
      SetForegroundWindow(target);
      if (attached) AttachThreadInput(me, fgThread, false);
    }
    Thread.Sleep(120);
    uint fgPid;
    return SamePath(Resolve(GetForegroundWindow(), out fgPid), exe) ? "ok" : "blocked";
  }

  // Closed means the handle is no longer a window or the window is no longer visible.
  static bool AllGone(List<TBWin> own) {
    foreach (var w in own) {
      IntPtr h = new IntPtr(w.hwnd);
      if (IsWindow(h) && IsWindowVisible(h)) return false;
    }
    return true;
  }

  static bool WaitUntilGone(List<TBWin> own, int limitMs) {
    for (int waited = 0; ; waited += WaitStepMs) {
      if (AllGone(own)) return true;
      if (waited >= limitMs) return false;
      Thread.Sleep(WaitStepMs);
    }
  }

  static string Close(List<TBWin> own) {
    int posted = 0;
    bool denied = false;
    foreach (var w in own) {
      if (PostMessage(new IntPtr(w.hwnd), WM_CLOSE, IntPtr.Zero, IntPtr.Zero)) posted++;
      else if (Marshal.GetLastWin32Error() == ERROR_ACCESS_DENIED) denied = true;
    }
    if (posted == 0) return denied ? "denied" : "failed";
    return WaitUntilGone(own, CloseWaitMs) ? "ok" : "still_open";
  }

  static string ForceClose(List<TBWin> own, string exe) {
    var seen = new HashSet<int>();
    bool ended = false;
    bool denied = false;
    foreach (var w in own) {
      if (!seen.Add(w.pid)) continue;
      IntPtr handle = OpenProcess(PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION, false, (uint)w.pid);
      if (handle == IntPtr.Zero) {
        if (Marshal.GetLastWin32Error() == ERROR_ACCESS_DENIED) denied = true;
        continue;
      }
      try {
        // Read the path from the very handle that will be ended, so a reused pid cannot slip in.
        if (!SamePath(PathOfHandle(handle), exe)) continue;
        if (TerminateProcess(handle, 1)) ended = true;
        else if (Marshal.GetLastWin32Error() == ERROR_ACCESS_DENIED) denied = true;
      } finally { CloseHandle(handle); }
    }
    if (ended) return WaitUntilGone(own, ForceWaitMs) ? "ok" : "still_open";
    return denied ? "denied" : "failed";
  }

  public static string Run(string mode, string exe) {
    var own = new List<TBWin>();
    foreach (var w in List()) if (SamePath(w.exe, exe)) own.Add(w);
    if (own.Count == 0) return "not_found";
    if (mode == "focus") return Focus(own, exe);
    if (mode == "close") return Close(own);
    if (mode == "force_close") return ForceClose(own, exe);
    return "failed";
  }
}
`;

/**
 * Moving windows. A second part of the same class, compiled only by the placement helper, so
 * the one-shot list, focus and close runs stay as small as they were.
 */
const PLACEMENT_SOURCE = `
public class TBHRow {
  public int n { get; set; }
  public string exe { get; set; }
  public long started { get; set; }
  public bool iconic { get; set; }
  public bool front { get; set; }
  public bool sizable { get; set; }
  public int monitor { get; set; }
}

public class TBHList {
  public List<TBHRow> windows = new List<TBHRow>();
  public List<TBMon> screens = new List<TBMon>();
}

[StructLayout(LayoutKind.Sequential)]
public struct TBWindowPlacement { public int length, flags, showCmd, minX, minY, maxX, maxY, left, top, right, bottom; }

public class TBMoveResult {
  public string status { get; set; }
  public bool aligned { get; set; }
}

public static partial class TBW {
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out TBRect r);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr h, ref TBWindowPlacement p);
  [DllImport("dwmapi.dll", EntryPoint = "DwmGetWindowAttribute")] static extern int DwmGetRect(IntPtr h, int attr, out TBRect r, int size);

  const int GWL_STYLE = -16;
  const int WS_CAPTION = 0xC00000;
  const int WS_MAXIMIZEBOX = 0x10000;
  const int SW_MAXIMIZE = 3;
  const int SW_SHOWNOACTIVATE = 4;
  const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
  const uint SWP_NOSIZE = 0x0001;
  const uint SWP_NOMOVE = 0x0002;
  const int WPF_RESTORETOMAXIMIZED = 2;
  const uint SWP_NOZORDER = 0x0004;
  const uint SWP_NOACTIVATE = 0x0010;
  const uint SWP_NOOWNERZORDER = 0x0200;
  const int AlignTolerancePx = 4;
  const int SettleMs = 40;
  const int MaxHandles = 4096;

  static readonly Dictionary<int, IntPtr> handleByNumber = new Dictionary<int, IntPtr>();
  static readonly Dictionary<int, string> exeByNumber = new Dictionary<int, string>();
  static readonly Dictionary<long, int> numberByHandle = new Dictionary<long, int>();
  static readonly Dictionary<string, long> startByPid = new Dictionary<string, long>();
  static int nextNumber = 1;

  static long StartOf(int pid, string exe) {
    string key = pid + "|" + exe;
    long value;
    if (startByPid.TryGetValue(key, out value)) return value;
    try { value = new DateTimeOffset(Process.GetProcessById(pid).StartTime).ToUnixTimeMilliseconds(); } catch { value = 0; }
    if (startByPid.Count > MaxHandles) startByPid.Clear();
    startByPid[key] = value;
    return value;
  }

  // The windows and screens for the helper. Each window gets a number that only means
  // something inside this run, and only while the window exists with the same program.
  public static TBHList HelperList() {
    var snap = Snapshot();
    var result = new TBHList();
    result.screens = snap.screens;
    if (numberByHandle.Count > MaxHandles) { numberByHandle.Clear(); handleByNumber.Clear(); exeByNumber.Clear(); }
    foreach (var w in snap.windows) {
      int n;
      string known;
      if (!numberByHandle.TryGetValue(w.hwnd, out n) || !exeByNumber.TryGetValue(n, out known) || !SamePath(known, w.exe)) {
        n = nextNumber++;
        numberByHandle[w.hwnd] = n;
        handleByNumber[n] = new IntPtr(w.hwnd);
        exeByNumber[n] = w.exe;
      }
      result.windows.Add(new TBHRow { n = n, exe = w.exe, started = StartOf(w.pid, w.exe), iconic = w.iconic, front = w.front, sizable = w.sizable, monitor = w.monitor });
    }
    return result;
  }

  static bool Near(TBRect a, TBRect b) {
    return Math.Abs(a.left - b.left) <= AlignTolerancePx && Math.Abs(a.top - b.top) <= AlignTolerancePx &&
      Math.Abs(a.right - b.right) <= AlignTolerancePx && Math.Abs(a.bottom - b.bottom) <= AlignTolerancePx;
  }

  static TBRect VisibleRect(IntPtr h) {
    TBRect e;
    if (DwmGetRect(h, DWMWA_EXTENDED_FRAME_BOUNDS, out e, Marshal.SizeOf(typeof(TBRect))) == 0) return e;
    GetWindowRect(h, out e);
    return e;
  }

  static TBMonitorInfo InfoOf(IntPtr monitor) {
    var info = new TBMonitorInfo();
    info.cbSize = Marshal.SizeOf(info);
    GetMonitorInfo(monitor, ref info);
    return info;
  }

  // The monitor the phone asked for: by its position in the last list, checked by adapter name.
  // A list that has changed since, or an unknown monitor, falls back to the main screen.
  static IntPtr PickMonitor(int index, string adapter) {
    var all = new List<IntPtr>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr m, IntPtr dc, ref TBRect r, IntPtr d) { all.Add(m); return true; }, IntPtr.Zero);
    if (index >= 0 && index < all.Count && string.Equals(InfoOf(all[index]).szDevice, adapter, StringComparison.OrdinalIgnoreCase)) return all[index];
    foreach (var m in all) if (string.Equals(InfoOf(m).szDevice, adapter, StringComparison.OrdinalIgnoreCase)) return m;
    foreach (var m in all) if ((InfoOf(m).dwFlags & MONITORINFOF_PRIMARY) != 0) return m;
    return all.Count > 0 ? all[0] : IntPtr.Zero;
  }

  static bool CoversMonitor(IntPtr h) {
    int style = GetWindowLong(h, GWL_STYLE);
    if ((style & WS_CAPTION) == WS_CAPTION) return false;
    TBRect r;
    if (!GetWindowRect(h, out r)) return false;
    TBRect m = InfoOf(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST)).rcMonitor;
    return r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom;
  }

  static int LastError() { return Marshal.GetLastWin32Error(); }

  // Sets the visible rectangle of a window. The window's own invisible frame is measured from
  // the window itself, and measured again after the move, because it follows the screen's scale.
  static string ApplyVisible(IntPtr h, TBRect target) {
    for (int pass = 0; pass < 2; pass++) {
      TBRect win;
      if (!GetWindowRect(h, out win)) return "failed";
      TBRect vis = VisibleRect(h);
      int inL = vis.left - win.left, inT = vis.top - win.top, inR = win.right - vis.right, inB = win.bottom - vis.bottom;
      int x = target.left - inL, y = target.top - inT;
      int cw = target.right - target.left + inL + inR, ch = target.bottom - target.top + inT + inB;
      if (!SetWindowPos(h, IntPtr.Zero, x, y, cw, ch, SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER)) {
        return LastError() == ERROR_ACCESS_DENIED ? "denied" : "failed";
      }
      Thread.Sleep(SettleMs);
      if (Near(VisibleRect(h), target)) break;
    }
    return "ok";
  }

  static TBRect Half(TBRect work, bool left) {
    int half = (work.right - work.left) / 2;
    return left ? new TBRect { left = work.left, top = work.top, right = work.left + half, bottom = work.bottom }
                : new TBRect { left = work.left + half, top = work.top, right = work.right, bottom = work.bottom };
  }

  // Same size (smaller only when it does not fit), same relative place on the target work area.
  static TBRect Kept(IntPtr h, TBRect fromWork, TBRect toWork) {
    TBRect vis = VisibleRect(h);
    int w = Math.Min(vis.right - vis.left, toWork.right - toWork.left);
    int ht = Math.Min(vis.bottom - vis.top, toWork.bottom - toWork.top);
    int freeFromX = (fromWork.right - fromWork.left) - (vis.right - vis.left);
    int freeFromY = (fromWork.bottom - fromWork.top) - (vis.bottom - vis.top);
    double fx = freeFromX > 0 ? Math.Min(1.0, Math.Max(0.0, (double)(vis.left - fromWork.left) / freeFromX)) : 0.5;
    double fy = freeFromY > 0 ? Math.Min(1.0, Math.Max(0.0, (double)(vis.top - fromWork.top) / freeFromY)) : 0.5;
    int x = toWork.left + (int)Math.Round(fx * ((toWork.right - toWork.left) - w));
    int y = toWork.top + (int)Math.Round(fy * ((toWork.bottom - toWork.top) - ht));
    return new TBRect { left = x, top = y, right = x + w, bottom = y + ht };
  }

  // The layout 'same' only exists for the helper, never for a phone: a window that is maximised, or
  // minimised from a maximised state, stays maximised on the new screen; anything else keeps its size.
  static string ResolveSame(IntPtr h) {
    if (IsZoomed(h)) return "full";
    if (IsIconic(h)) {
      var p = new TBWindowPlacement();
      p.length = Marshal.SizeOf(p);
      if (GetWindowPlacement(h, ref p) && (p.flags & WPF_RESTORETOMAXIMIZED) != 0) return "full";
    }
    return "keep";
  }

  // layout: keep, full, left, right or same. dry only reports whether the window is already there.
  public static TBMoveResult Move(int number, int monitorIndex, string adapter, string layout, bool dry) {
    var result = new TBMoveResult { status = "failed", aligned = false };
    IntPtr h;
    string exe;
    if (!handleByNumber.TryGetValue(number, out h) || !exeByNumber.TryGetValue(number, out exe)) { result.status = "no_window"; return result; }
    IntPtr old = UseTruePixels();
    try {
      uint pid;
      if (!IsWindow(h) || !IsWindowVisible(h) || !SamePath(Resolve(h, out pid), exe)) { result.status = "no_window"; return result; }
      if (CoversMonitor(h)) { result.status = "fullscreen"; return result; }
      bool same = layout == "same";
      if (same) layout = ResolveSame(h);
      IntPtr target = PickMonitor(monitorIndex, adapter);
      if (target == IntPtr.Zero) return result;
      TBRect toWork = InfoOf(target).rcWork;
      IntPtr current = MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST);
      bool onTarget = current == target;
      if (dry) {
        result.status = "ok";
        if (IsIconic(h)) return result;
        if (layout == "full") result.aligned = onTarget && (IsZoomed(h) || Near(VisibleRect(h), toWork));
        else if (layout == "keep") result.aligned = onTarget;
        else result.aligned = Near(VisibleRect(h), Half(toWork, layout == "left"));
        return result;
      }
      if (IsIconic(h)) {
        ShowWindow(h, SW_SHOWNOACTIVATE);
        if (IsIconic(h)) ShowWindow(h, SW_RESTORE);
      }
      if (IsZoomed(h) && !(layout == "full" && onTarget)) {
        ShowWindow(h, SW_SHOWNOACTIVATE);
        if (IsZoomed(h)) ShowWindow(h, SW_RESTORE);
      }
      string status = "ok";
      if (layout == "left" || layout == "right") {
        status = ApplyVisible(h, Half(toWork, layout == "left"));
      } else if (layout == "full") {
        if (!IsZoomed(h)) {
          if (!onTarget) status = ApplyVisible(h, Kept(h, InfoOf(current).rcWork, toWork));
          if (status == "ok") {
            if ((GetWindowLong(h, GWL_STYLE) & WS_MAXIMIZEBOX) != 0) ShowWindow(h, SW_MAXIMIZE);
            if (!IsZoomed(h)) status = ApplyVisible(h, toWork);
          }
        }
      } else if (!onTarget) {
        status = ApplyVisible(h, Kept(h, InfoOf(current).rcWork, toWork));
      }
      result.status = status;
      if (status == "ok") {
        IntPtr now = MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST);
        if (layout == "full") result.aligned = now == target && (IsZoomed(h) || Near(VisibleRect(h), toWork));
        else if (layout == "keep") result.aligned = now == target;
        else result.aligned = Near(VisibleRect(h), Half(toWork, layout == "left"));
        // A moved window is raised without taking the focus, so it is not hidden behind another one.
        // HWND_TOP alone is often ignored from a background process, so it is put on top and
        // right away taken off the topmost layer. A window that was topmost is left alone.
        if (same && (GetWindowLong(h, GWL_EXSTYLE) & 0x8) == 0) {
          SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
          SetWindowPos(h, new IntPtr(-2), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }
      }
      return result;
    } catch { return result; }
    finally { RestoreDpi(old); }
  }
}
`;

export const WINDOWS_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
${CSHARP_SOURCE}
'@
$mode = $env:TAPBRIDGE_WIN_MODE
$exe = $env:TAPBRIDGE_WIN_EXE
if ($mode -eq 'list') {
  $snap = [TBW]::Snapshot()
  $windows = @($snap.windows | ForEach-Object { [pscustomobject]@{ exe = $_.exe; pid = $_.pid; desc = $_.desc; iconic = $_.iconic; front = $_.front; monitor = $_.monitor } })
  $screens = @($snap.screens | ForEach-Object { [pscustomobject]@{ adapter = $_.adapter; deviceId = $_.deviceId; main = $_.main; x = $_.x; y = $_.y; width = $_.width; height = $_.height } })
  ConvertTo-Json -Compress -Depth 4 -InputObject ([pscustomobject]@{ windows = $windows; screens = $screens })
} else {
  ConvertTo-Json -Compress -InputObject @{ status = [TBW]::Run($mode, $exe) }
}
`;

/**
 * The placement helper stays alive while placements are pending. It reads one JSON command per
 * line on stdin (list, move) and answers with one JSON line each. It ends when stdin closes.
 * The C# source (TAPBRIDGE_WIN_SOURCE) compiles once for the whole scene.
 */
export const HELPER_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition $env:TAPBRIDGE_WIN_SOURCE
function Send-Line($o) { [Console]::Out.WriteLine((ConvertTo-Json -Compress -Depth 6 -InputObject $o)); [Console]::Out.Flush() }
Send-Line @{ ready = $true }
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $id = 0
  try {
    $cmd = ConvertFrom-Json -InputObject $line
    $id = $cmd.id
    if ($cmd.cmd -eq 'list') {
      $l = [TBW]::HelperList()
      $w = @($l.windows | ForEach-Object { [pscustomobject]@{ n = $_.n; exe = $_.exe; started = $_.started; iconic = $_.iconic; front = $_.front; sizable = $_.sizable; monitor = $_.monitor } })
      $sc = @($l.screens | ForEach-Object { [pscustomobject]@{ adapter = $_.adapter; deviceId = $_.deviceId; main = $_.main; x = $_.x; y = $_.y; width = $_.width; height = $_.height } })
      Send-Line ([pscustomobject]@{ id = $id; windows = $w; screens = $sc })
    } elseif ($cmd.cmd -eq 'move') {
      $r = [TBW]::Move([int]$cmd.window, [int]$cmd.monitor, [string]$cmd.adapter, [string]$cmd.layout, [bool]$cmd.dry)
      Send-Line ([pscustomobject]@{ id = $id; status = $r.status; aligned = $r.aligned })
    } else { Send-Line ([pscustomobject]@{ id = $id; status = 'failed' }) }
  } catch { Send-Line ([pscustomobject]@{ id = $id; status = 'failed' }) }
}
`;

export const HELPER_SOURCE = `${CSHARP_SOURCE}
${PLACEMENT_SOURCE}`;

/**
 * The script itself is too long for a command line (Windows allows 32767 characters and the
 * encoded script no longer fits), so it travels in an environment variable. The command line
 * only holds this fixed line, which compiles and runs that variable.
 */
export const BOOTSTRAP_SCRIPT = '& ([scriptblock]::Create($env:TAPBRIDGE_WIN_SCRIPT))';

export type PowerShellCommand = { file: string; args: string[]; env: Record<string, string> };

export const buildHelperCommand = (): PowerShellCommand => ({
  file: 'powershell.exe',
  args: [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    Buffer.from(BOOTSTRAP_SCRIPT, 'utf16le').toString('base64')
  ],
  env: { TAPBRIDGE_WIN_SCRIPT: HELPER_SCRIPT, TAPBRIDGE_WIN_SOURCE: HELPER_SOURCE }
});

export const buildPowerShellCommand = (request: ScriptRequest): PowerShellCommand => ({
  file: 'powershell.exe',
  args: [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    Buffer.from(BOOTSTRAP_SCRIPT, 'utf16le').toString('base64')
  ],
  env: {
    TAPBRIDGE_WIN_SCRIPT: WINDOWS_SCRIPT,
    TAPBRIDGE_WIN_MODE: request.mode,
    TAPBRIDGE_WIN_EXE: request.mode === 'list' ? '' : request.exePath
  }
});

/** Runs the fixed script and returns what it printed. Rejects on a timeout or a failure. */
export const runPowerShell = (
  request: ScriptRequest,
  timeoutMs: number = SCRIPT_TIMEOUT_MS
): Promise<string> =>
  new Promise((resolve, reject) => {
    const command = buildPowerShellCommand(request);
    execFile(
      command.file,
      command.args,
      {
        timeout: timeoutMs,
        maxBuffer: SCRIPT_MAX_BYTES,
        windowsHide: true,
        encoding: 'utf8',
        env: { ...process.env, ...command.env }
      },
      (error, stdout) => (error ? reject(error) : resolve(stdout))
    );
  });
