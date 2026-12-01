import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { execFile } from 'child_process';
export type DiscoveredAppInternal = {
  id: string;
  name: string;
  target: string;
  iconPath?: string;
};

type DiscoverOptions = {
  includeIcons?: boolean;
};

const MAX_ICON_BYTES = 300 * 1024;

const getIconMime = (filePath: string) => {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.svg') return 'image/svg+xml';
  return '';
};

export const canLoadIcon = (filePath?: string) => {
  if (!filePath) return false;
  const mime = getIconMime(filePath);
  if (!mime) return false;

  try {
    const stat = fs.statSync(filePath);
    return stat.size <= MAX_ICON_BYTES;
  } catch {
    return false;
  }
};

const slugify = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'app';

const hash = (value: string) => {
  let h = 0;
  for (let i = 0; i < value.length; i += 1) {
    h = (h * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(h).toString(36);
};

const makeId = (name: string, target: string) => `${slugify(name)}-${hash(target)}`;

const listFilesRecursive = (dir: string, predicate: (file: string) => boolean, out: string[]) => {
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      listFilesRecursive(full, predicate, out);
    } else if (entry.isFile() && predicate(full)) {
      out.push(full);
    }
  }
};

export const iconPathToDataUri = (filePath?: string) => {
  if (!filePath) return undefined;
  const mime = getIconMime(filePath);
  if (!mime) return undefined;
  if (!canLoadIcon(filePath)) return undefined;

  try {
    if (mime === 'image/svg+xml') {
      const raw = fs.readFileSync(filePath, 'utf8');
      const encoded = encodeURIComponent(raw);
      return `data:${mime};utf8,${encoded}`;
    }
    const data = fs.readFileSync(filePath);
    return `data:${mime};base64,${data.toString('base64')}`;
  } catch {
    return undefined;
  }
};

const resolveLinuxIconPath = (iconName?: string) => {
  if (!iconName) return undefined;

  if (iconName.includes('/') && fs.existsSync(iconName)) {
    return iconName;
  }

  const home = os.homedir();
  const iconDirs = [
    path.join(home, '.local/share/icons'),
    path.join(home, '.icons'),
    '/usr/local/share/icons',
    '/usr/share/icons',
    '/usr/share/pixmaps',
    '/var/lib/snapd/desktop/icons'
  ];

  const sizes = ['512x512', '256x256', '192x192', '128x128', '96x96', '64x64', '48x48', '32x32', '24x24', '22x22', '16x16'];
  const exts = ['png', 'jpg', 'jpeg', 'webp', 'svg'];
  const hasExt = path.extname(iconName).length > 0;
  const names = hasExt ? [iconName] : exts.map((ext) => `${iconName}.${ext}`);

  for (const base of iconDirs) {
    for (const size of sizes) {
      for (const name of names) {
        const candidate = path.join(base, 'hicolor', size, 'apps', name);
        if (fs.existsSync(candidate)) return candidate;
      }
    }

    for (const name of names) {
      const pixmapCandidate = path.join(base, name);
      if (fs.existsSync(pixmapCandidate)) return pixmapCandidate;
    }
  }

  for (const base of iconDirs) {
    let themes: fs.Dirent[] = [];
    try {
      themes = fs.readdirSync(base, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const theme of themes) {
      if (!theme.isDirectory()) continue;
      const themeRoot = path.join(base, theme.name);
      for (const size of sizes) {
        for (const name of names) {
          const candidate = path.join(themeRoot, size, 'apps', name);
          if (fs.existsSync(candidate)) return candidate;
        }
      }
      for (const name of names) {
        const scalableCandidate = path.join(themeRoot, 'scalable', 'apps', name);
        if (fs.existsSync(scalableCandidate)) return scalableCandidate;
        const appsCandidate = path.join(themeRoot, 'apps', name);
        if (fs.existsSync(appsCandidate)) return appsCandidate;
      }
    }
  }

  return undefined;
};

const sanitizeDesktopExec = (exec: string) => {
  if (!exec) return '';
  let cleaned = exec.replace(/%%/g, '%');
  cleaned = cleaned.replace(/%[fFuUdDnNickvm]/g, '');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  return cleaned;
};

const parseDesktopEntry = (content: string) => {
  const entry: Record<string, string> = {};
  let inDesktopEntry = false;
  const lines = content.split(/\r?\n/);

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      inDesktopEntry = line.slice(1, -1) === 'Desktop Entry';
      continue;
    }
    if (!inDesktopEntry) continue;
    const idx = line.indexOf('=');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    entry[key] = value;
  }

  return entry;
};

const pickDesktopName = (entry: Record<string, string>) => {
  if (entry.Name) return entry.Name;
  const localized = Object.keys(entry).find((key) => key.startsWith('Name['));
  return localized ? entry[localized] : undefined;
};

const discoverLinuxApps = () => {
  const desktopDirs = [
    '/usr/share/applications',
    '/usr/local/share/applications',
    path.join(os.homedir(), '.local/share/applications'),
    '/var/lib/flatpak/exports/share/applications',
    path.join(os.homedir(), '.local/share/flatpak/exports/share/applications'),
    '/var/lib/snapd/desktop/applications'
  ];

  const desktopFiles: string[] = [];
  for (const dir of desktopDirs) {
    listFilesRecursive(dir, (file) => file.endsWith('.desktop'), desktopFiles);
  }

  const seen = new Set<string>();
  const results: DiscoveredAppInternal[] = [];

  for (const filePath of desktopFiles) {
    let raw = '';
    try {
      raw = fs.readFileSync(filePath, 'utf8');
    } catch {
      continue;
    }

    const entry = parseDesktopEntry(raw);
    if (!entry || (entry.Type && entry.Type !== 'Application')) continue;
    if (entry.NoDisplay?.toLowerCase() === 'true') continue;
    if (entry.Hidden?.toLowerCase() === 'true') continue;

    const name = pickDesktopName(entry);
    if (!name) continue;

    const target = sanitizeDesktopExec(entry.Exec || '');
    if (!target) continue;

    const iconPath = resolveLinuxIconPath(entry.Icon);

    const idBase = makeId(name, target);
    let id = idBase;
    let suffix = 1;
    while (seen.has(id)) {
      id = `${idBase}-${suffix}`;
      suffix += 1;
    }
    seen.add(id);

    results.push({
      id,
      name,
      target,
      iconPath
    });
  }

  return results.sort((a, b) => a.name.localeCompare(b.name));
};

const WINDOWS_ICON_DIR = path.join(os.tmpdir(), 'tapbridge-icons');

const WINDOWS_DISCOVERY_PS = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public class TapBridgeShellIcon {
    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b")]
    interface IShellItemImageFactory {
        void GetImage([In] SIZE size, [In] int flags, out IntPtr phbm);
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct SIZE { public int cx; public int cy; }

    [StructLayout(LayoutKind.Sequential)]
    struct BITMAP {
        public int bmType;
        public int bmWidth;
        public int bmHeight;
        public int bmWidthBytes;
        public ushort bmPlanes;
        public ushort bmBitsPixel;
        public IntPtr bmBits;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct BITMAPINFOHEADER {
        public uint biSize;
        public int biWidth;
        public int biHeight;
        public ushort biPlanes;
        public ushort biBitCount;
        public uint biCompression;
        public uint biSizeImage;
        public int biXPelsPerMeter;
        public int biYPelsPerMeter;
        public uint biClrUsed;
        public uint biClrImportant;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct BITMAPINFO {
        public BITMAPINFOHEADER bmiHeader;
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void SHCreateItemFromParsingName(
        [In] string pszPath, IntPtr pbc,
        [In, MarshalAs(UnmanagedType.LPStruct)] Guid riid,
        [Out, MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory ppv);

    [DllImport("gdi32.dll")]
    static extern bool DeleteObject(IntPtr hObject);

    [DllImport("gdi32.dll")]
    static extern int GetObject(IntPtr hgdiobj, int cbBuffer, out BITMAP lpvObject);

    [DllImport("gdi32.dll")]
    static extern int GetDIBits(IntPtr hdc, IntPtr hbmp, uint uStartScan, uint cScanLines, byte[] lpvBits, ref BITMAPINFO lpbi, uint uUsage);

    [DllImport("user32.dll")]
    static extern IntPtr GetDC(IntPtr hWnd);

    [DllImport("user32.dll")]
    static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

    public static bool SaveAppIcon(string appId, string outPath, int size) {
        IntPtr hbm = IntPtr.Zero;
        try {
            IShellItemImageFactory factory;
            SHCreateItemFromParsingName("shell:AppsFolder\\\\" + appId, IntPtr.Zero, typeof(IShellItemImageFactory).GUID, out factory);
            factory.GetImage(new SIZE { cx = size, cy = size }, 0x04, out hbm);
            BITMAP bm;
            if (GetObject(hbm, Marshal.SizeOf(typeof(BITMAP)), out bm) == 0) return false;
            if (bm.bmBitsPixel == 32 && bm.bmWidth > 0 && bm.bmHeight > 0) {
                var bi = new BITMAPINFO();
                bi.bmiHeader.biSize = (uint)Marshal.SizeOf(typeof(BITMAPINFOHEADER));
                bi.bmiHeader.biWidth = bm.bmWidth;
                bi.bmiHeader.biHeight = -bm.bmHeight;
                bi.bmiHeader.biPlanes = 1;
                bi.bmiHeader.biBitCount = 32;
                bi.bmiHeader.biCompression = 0;
                byte[] pixels = new byte[bm.bmWidth * bm.bmHeight * 4];
                IntPtr hdc = GetDC(IntPtr.Zero);
                try {
                    GetDIBits(hdc, hbm, 0, (uint)bm.bmHeight, pixels, ref bi, 0);
                } finally {
                    ReleaseDC(IntPtr.Zero, hdc);
                }
                bool hasAlpha = false;
                for (int i = 3; i < pixels.Length; i += 4) {
                    if (pixels[i] != 0) { hasAlpha = true; break; }
                }
                if (hasAlpha) {
                    using (var bmp = new Bitmap(bm.bmWidth, bm.bmHeight, PixelFormat.Format32bppArgb)) {
                        var data = bmp.LockBits(new Rectangle(0, 0, bm.bmWidth, bm.bmHeight), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
                        Marshal.Copy(pixels, 0, data.Scan0, pixels.Length);
                        bmp.UnlockBits(data);
                        bmp.Save(outPath, ImageFormat.Png);
                    }
                    return true;
                }
            }
            using (var bmp = Image.FromHbitmap(hbm)) {
                bmp.Save(outPath, ImageFormat.Png);
            }
            return true;
        } catch {
            return false;
        } finally {
            if (hbm != IntPtr.Zero) DeleteObject(hbm);
        }
    }
}
"@ -ReferencedAssemblies System.Drawing

$iconDir = $env:TAPBRIDGE_ICON_DIR
New-Item -ItemType Directory -Force -Path $iconDir | Out-Null
$sha = [System.Security.Cryptography.SHA256]::Create()
$apps = Get-StartApps
$out = @()
foreach ($a in $apps) {
    if ([string]::IsNullOrWhiteSpace($a.Name) -or [string]::IsNullOrWhiteSpace($a.AppID)) { continue }
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($a.AppID)
    $hashBytes = $sha.ComputeHash($bytes)
    $hex = -join ($hashBytes[0..11] | ForEach-Object { $_.ToString("x2") })
    $iconFile = Join-Path $iconDir "$hex.png"
    if (-not (Test-Path $iconFile)) {
        [void][TapBridgeShellIcon]::SaveAppIcon($a.AppID, $iconFile, 64)
    }
    $hasIcon = Test-Path $iconFile
    $out += [PSCustomObject]@{
        name = $a.Name
        appId = $a.AppID
        iconFile = $(if ($hasIcon) { $iconFile } else { $null })
    }
}
$sha.Dispose()
ConvertTo-Json -InputObject @($out) -Compress
`;

const NOISE_NAME_RE =
  /^(uninstall\b|install additional tools|what is new\b|license\b)|(\b(manuals?|documentation|release notes|faqs)\b)|\bhelp$/i;
const NOISE_APPID_RE = /^(https?:\/\/)|(\.(txt|pdf|chm|url)$)/i;

const isNoiseWindowsApp = (name: string, appId: string) => {
  if (name === 'Get Help') return false;
  return NOISE_NAME_RE.test(name.trim()) || NOISE_APPID_RE.test(appId.trim());
};

const discoverWindowsShortcutsFallback = () => {
  const appData = process.env.APPDATA || '';
  const programData = process.env.PROGRAMDATA || 'C:\\ProgramData';
  const dirs = [
    path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(programData, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
  ];

  const shortcutFiles: string[] = [];
  for (const dir of dirs) {
    listFilesRecursive(
      dir,
      (file) => file.endsWith('.lnk') || file.endsWith('.appref-ms'),
      shortcutFiles
    );
  }

  const seen = new Set<string>();
  const results: DiscoveredAppInternal[] = [];

  for (const filePath of shortcutFiles) {
    const name = path.basename(filePath).replace(/\.(lnk|appref-ms)$/i, '');
    if (!name || NOISE_NAME_RE.test(name)) continue;
    const target = filePath;
    const idBase = makeId(name, target);
    let id = idBase;
    let suffix = 1;
    while (seen.has(id)) {
      id = `${idBase}-${suffix}`;
      suffix += 1;
    }
    seen.add(id);
    results.push({ id, name, target });
  }

  return results.sort((a, b) => a.name.localeCompare(b.name));
};

type RawWindowsStartApp = {
  name?: string;
  appId?: string;
  iconFile?: string | null;
};

let cachedWindowsApps: DiscoveredAppInternal[] | null = null;
let windowsDiscoveryInFlight: Promise<DiscoveredAppInternal[]> | null = null;

const runWindowsDiscovery = (): Promise<DiscoveredAppInternal[]> => {
  const encoded = Buffer.from(WINDOWS_DISCOVERY_PS, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      {
        env: { ...process.env, TAPBRIDGE_ICON_DIR: WINDOWS_ICON_DIR },
        maxBuffer: 8 * 1024 * 1024,
        timeout: 45_000,
        windowsHide: true
      },
      (error, stdout) => {
        if (error || !stdout.trim()) {
          resolve(cachedWindowsApps ?? discoverWindowsShortcutsFallback());
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim()) as RawWindowsStartApp | RawWindowsStartApp[];
          const list = Array.isArray(parsed) ? parsed : [parsed];
          const seen = new Set<string>();
          const results: DiscoveredAppInternal[] = [];

          for (const item of list) {
            const name = item.name?.trim();
            const appId = item.appId?.trim();
            if (!name || !appId || isNoiseWindowsApp(name, appId)) continue;
            const target = `shell:AppsFolder\\${appId}`;
            const idBase = makeId(name, target);
            let id = idBase;
            let suffix = 1;
            while (seen.has(id)) {
              id = `${idBase}-${suffix}`;
              suffix += 1;
            }
            seen.add(id);

            let iconPath: string | undefined;
            if (item.iconFile && fs.existsSync(item.iconFile)) {
              iconPath = item.iconFile;
            } else {
              const fallbackIcon = path.join(
                WINDOWS_ICON_DIR,
                `${crypto.createHash('sha256').update(appId, 'utf8').digest('hex').slice(0, 24)}.png`
              );
              if (fs.existsSync(fallbackIcon)) {
                iconPath = fallbackIcon;
              }
            }

            results.push({ id, name, target, iconPath });
          }

          results.sort((a, b) => a.name.localeCompare(b.name));
          cachedWindowsApps = results;
          resolve(results);
        } catch {
          resolve(cachedWindowsApps ?? discoverWindowsShortcutsFallback());
        }
      }
    );
  });
};

const discoverWindowsAppsAsync = () => {
  if (!windowsDiscoveryInFlight) {
    windowsDiscoveryInFlight = runWindowsDiscovery().finally(() => {
      windowsDiscoveryInFlight = null;
    });
  }
  return windowsDiscoveryInFlight;
};

const discoverWindowsApps = () => cachedWindowsApps ?? discoverWindowsShortcutsFallback();

const discoverMacApps = () => {
  const home = os.homedir();
  const appDirs = ['/Applications', '/System/Applications', path.join(home, 'Applications')];
  const results: DiscoveredAppInternal[] = [];
  const seen = new Set<string>();

  for (const dir of appDirs) {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.endsWith('.app')) continue;
      const name = entry.name.replace(/\.app$/i, '');
      const target = path.join(dir, entry.name);
      const idBase = makeId(name, target);
      let id = idBase;
      let suffix = 1;
      while (seen.has(id)) {
        id = `${idBase}-${suffix}`;
        suffix += 1;
      }
      seen.add(id);
      results.push({ id, name, target });
    }
  }

  return results.sort((a, b) => a.name.localeCompare(b.name));
};

export const discoverApps = (_options: DiscoverOptions = {}): DiscoveredAppInternal[] => {
  switch (process.platform) {
    case 'win32':
      return discoverWindowsApps();
    case 'darwin':
      return discoverMacApps();
    default:
      return discoverLinuxApps();
  }
};

export const discoverAppsAsync = async (
  _options: DiscoverOptions = {}
): Promise<DiscoveredAppInternal[]> => {
  switch (process.platform) {
    case 'win32':
      return discoverWindowsAppsAsync();
    case 'darwin':
      return discoverMacApps();
    default:
      return discoverLinuxApps();
  }
};
