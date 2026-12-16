import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { DesktopExecMetadata, parseDesktopExec, unescapeDesktopString } from './execParser';

export type DiscoveredAppInternal = {
  id: string;
  name: string;
  target: string;
  iconPath?: string;
  execCommand?: string;
  execArgs?: string[];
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

export type IconValidationOptions = {
  approvedRoots?: string[];
  realpathSync?: (filePath: string) => string;
  statSync?: (filePath: string) => fs.Stats;
  readFileSync?: typeof fs.readFileSync;
};

export type LinuxDiscoveryOptions = {
  desktopDirs?: string[];
  approvedDesktopRoots?: string[];
  iconDirs?: string[];
  approvedIconRoots?: string[];
  maxDepth?: number;
  maxFiles?: number;
  existsSync?: (p: string) => boolean;
  realpathSync?: (p: string) => string;
  statSync?: (p: string) => fs.Stats;
  readdirSync?: typeof fs.readdirSync;
  readFileSync?: typeof fs.readFileSync;
};

export const getDefaultLinuxIconDirs = () => {
  const home = os.homedir();
  return [
    path.join(home, '.local/share/icons'),
    path.join(home, '.icons'),
    '/usr/local/share/icons',
    '/usr/share/icons',
    '/usr/share/pixmaps',
    '/var/lib/snapd/desktop/icons',
    '/var/lib/flatpak/exports/share/icons'
  ];
};

export const getDefaultLinuxDesktopDirs = () => [
  '/usr/share/applications',
  '/usr/local/share/applications',
  path.join(os.homedir(), '.local/share/applications'),
  '/var/lib/flatpak/exports/share/applications',
  path.join(os.homedir(), '.local/share/flatpak/exports/share/applications'),
  '/var/lib/snapd/desktop/applications'
];

export const getDefaultLinuxDesktopTargetRoots = () => [
  ...getDefaultLinuxDesktopDirs(),
  '/usr/share',
  '/usr/local/share',
  '/var/lib/flatpak',
  '/var/lib/snapd',
  '/snap',
  '/opt',
  path.join(os.homedir(), '.local/share')
];

const isSameOrChildPath = (candidate: string, root: string) => {
  if (candidate === root) return true;
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  return candidate.startsWith(prefix);
};

export const resolvePathWithinRoots = (
  targetPath: string,
  approvedRoots: string[],
  realpathSyncFn: (p: string) => string = fs.realpathSync
): string | undefined => {
  let canonicalTarget: string;
  try {
    canonicalTarget = realpathSyncFn(targetPath);
  } catch {
    return undefined;
  }

  for (const root of approvedRoots) {
    let canonicalRoot: string;
    try {
      canonicalRoot = realpathSyncFn(root);
    } catch {
      continue;
    }
    if (isSameOrChildPath(canonicalTarget, canonicalRoot)) {
      return canonicalTarget;
    }
  }
  return undefined;
};

const getApprovedIconRootsForPlatform = (options?: IconValidationOptions): string[] | undefined => {
  if (options?.approvedRoots) return options.approvedRoots;
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    return getDefaultLinuxIconDirs();
  }
  return undefined;
};

export const canLoadIcon = (filePath?: string, options?: IconValidationOptions) => {
  if (!filePath) return false;
  const mime = getIconMime(filePath);
  if (!mime) return false;

  const approvedRoots = getApprovedIconRootsForPlatform(options);
  const realpathFn = options?.realpathSync ?? fs.realpathSync;
  const statFn = options?.statSync ?? fs.statSync;

  let targetToStat = filePath;
  if (approvedRoots) {
    const canonical = resolvePathWithinRoots(filePath, approvedRoots, realpathFn);
    if (!canonical) return false;
    targetToStat = canonical;
  }

  try {
    const stat = statFn(targetToStat);
    return stat.isFile() && stat.size <= MAX_ICON_BYTES;
  } catch {
    return false;
  }
};

const slugify = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'app';

const makeId = (name: string, target: string) => {
  const digest = crypto.createHash('sha256').update(target, 'utf8').digest('hex').slice(0, 10);
  return `${slugify(name)}-${digest}`;
};

const listFilesRecursive = (
  dir: string,
  predicate: (file: string) => boolean,
  out: string[],
  options: {
    approvedRoots?: string[];
    maxDepth?: number;
    maxFiles?: number;
    depth?: number;
    visitedDirs?: Set<string>;
    realpathSync?: (p: string) => string;
    statSync?: (p: string) => fs.Stats;
    readdirSync?: typeof fs.readdirSync;
  } = {}
) => {
  const maxDepth = options.maxDepth ?? 6;
  const maxFiles = options.maxFiles ?? 5000;
  const depth = options.depth ?? 0;
  const visitedDirs = options.visitedDirs ?? new Set<string>();
  const realpathFn = options.realpathSync ?? fs.realpathSync;
  const statFn = options.statSync ?? fs.statSync;
  const readdirFn = options.readdirSync ?? fs.readdirSync;

  if (depth > maxDepth || out.length >= maxFiles) return;

  let canonicalDir: string;
  try {
    canonicalDir = realpathFn(dir);
  } catch {
    return;
  }
  if (
    options.approvedRoots &&
    !resolvePathWithinRoots(canonicalDir, options.approvedRoots, realpathFn)
  ) {
    return;
  }
  if (visitedDirs.has(canonicalDir)) {
    return;
  }
  visitedDirs.add(canonicalDir);

  let entries: fs.Dirent[] = [];
  try {
    entries = readdirFn(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (out.length >= maxFiles) break;
    const full = path.join(dir, entry.name);

    let canonicalEntry: string;
    let stat: fs.Stats;
    try {
      canonicalEntry = realpathFn(full);
      stat = statFn(canonicalEntry);
    } catch {
      continue;
    }

    if (
      options.approvedRoots &&
      !resolvePathWithinRoots(canonicalEntry, options.approvedRoots, realpathFn)
    ) {
      continue;
    }

    if (stat.isDirectory()) {
      listFilesRecursive(full, predicate, out, {
        ...options,
        depth: depth + 1,
        visitedDirs
      });
    } else if (stat.isFile() && predicate(full)) {
      out.push(canonicalEntry);
    }
  }
};

export const iconPathToDataUri = (filePath?: string, options?: IconValidationOptions) => {
  if (!filePath) return undefined;
  const mime = getIconMime(filePath);
  if (!mime) return undefined;
  if (!canLoadIcon(filePath, options)) return undefined;

  const approvedRoots = getApprovedIconRootsForPlatform(options);
  const realpathFn = options?.realpathSync ?? fs.realpathSync;
  const readFileFn = options?.readFileSync ?? fs.readFileSync;
  let targetToRead = filePath;
  if (approvedRoots) {
    const canonical = resolvePathWithinRoots(filePath, approvedRoots, realpathFn);
    if (!canonical) return undefined;
    targetToRead = canonical;
  }

  try {
    if (mime === 'image/svg+xml') {
      const raw = readFileFn(targetToRead, 'utf8');
      const encoded = encodeURIComponent(raw);
      return `data:${mime};utf8,${encoded}`;
    }
    const data = readFileFn(targetToRead);
    return `data:${mime};base64,${data.toString('base64')}`;
  } catch {
    return undefined;
  }
};

export const resolveLinuxIconPath = (iconName?: string, options?: LinuxDiscoveryOptions) => {
  if (!iconName) return undefined;

  const iconDirs = options?.iconDirs ?? getDefaultLinuxIconDirs();
  const approvedRoots = options?.approvedIconRoots ?? iconDirs;
  const existsFn = options?.existsSync ?? fs.existsSync;
  const realpathFn = options?.realpathSync ?? fs.realpathSync;
  const readdirFn = options?.readdirSync ?? fs.readdirSync;

  const verifyApproved = (candidate: string): string | undefined => {
    if (!existsFn(candidate)) return undefined;
    return resolvePathWithinRoots(candidate, approvedRoots, realpathFn);
  };

  if (iconName.includes('/') || iconName.includes('\\') || path.isAbsolute(iconName)) {
    return verifyApproved(iconName);
  }

  const sizes = [
    '512x512',
    '256x256',
    '192x192',
    '128x128',
    '96x96',
    '64x64',
    '48x48',
    '32x32',
    '24x24',
    '22x22',
    '16x16'
  ];
  const exts = ['png', 'jpg', 'jpeg', 'webp', 'svg'];
  const hasExt = path.extname(iconName).length > 0;
  const names = hasExt ? [iconName] : exts.map((ext) => `${iconName}.${ext}`);

  for (const base of iconDirs) {
    for (const size of sizes) {
      for (const name of names) {
        const verified = verifyApproved(path.join(base, 'hicolor', size, 'apps', name));
        if (verified) return verified;
      }
    }

    for (const name of names) {
      const verified = verifyApproved(path.join(base, name));
      if (verified) return verified;
    }
  }

  for (const base of iconDirs) {
    let themes: fs.Dirent[] = [];
    try {
      themes = readdirFn(base, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const theme of themes) {
      if (!theme.isDirectory()) continue;
      const themeRoot = path.join(base, theme.name);
      for (const size of sizes) {
        for (const name of names) {
          const verified = verifyApproved(path.join(themeRoot, size, 'apps', name));
          if (verified) return verified;
        }
      }
      for (const name of names) {
        const scalableVerified = verifyApproved(path.join(themeRoot, 'scalable', 'apps', name));
        if (scalableVerified) return scalableVerified;
        const appsVerified = verifyApproved(path.join(themeRoot, 'apps', name));
        if (appsVerified) return appsVerified;
      }
    }
  }

  return undefined;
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
    const value = unescapeDesktopString(line.slice(idx + 1).trim());
    entry[key] = value;
  }

  return entry;
};

const pickDesktopName = (entry: Record<string, string>) => {
  if (entry.Name) return entry.Name;
  const localized = Object.keys(entry).find((key) => key.startsWith('Name['));
  return localized ? entry[localized] : undefined;
};

export const discoverLinuxApps = (options?: LinuxDiscoveryOptions) => {
  const desktopDirs = options?.desktopDirs ?? getDefaultLinuxDesktopDirs();
  const approvedDesktopRoots = options?.approvedDesktopRoots ?? getDefaultLinuxDesktopTargetRoots();
  const readFileFn = options?.readFileSync ?? fs.readFileSync;

  const desktopFiles: string[] = [];
  const visitedDirs = new Set<string>();
  for (const dir of desktopDirs) {
    listFilesRecursive(dir, (file) => file.endsWith('.desktop'), desktopFiles, {
      approvedRoots: approvedDesktopRoots,
      maxDepth: options?.maxDepth ?? 6,
      maxFiles: options?.maxFiles ?? 5000,
      visitedDirs,
      realpathSync: options?.realpathSync,
      statSync: options?.statSync,
      readdirSync: options?.readdirSync
    });
  }

  const seen = new Set<string>();
  const results: DiscoveredAppInternal[] = [];

  for (const filePath of desktopFiles) {
    let raw = '';
    try {
      raw = readFileFn(filePath, 'utf8');
    } catch {
      continue;
    }

    const entry = parseDesktopEntry(raw);
    if (!entry || (entry.Type && entry.Type !== 'Application')) continue;
    if (entry.NoDisplay?.toLowerCase() === 'true') continue;
    if (entry.Hidden?.toLowerCase() === 'true') continue;

    const name = pickDesktopName(entry);
    if (!name) continue;

    const meta: DesktopExecMetadata = {
      name,
      icon: entry.Icon,
      desktopFilePath: filePath
    };
    const parsedExec = parseDesktopExec(entry.Exec || '', meta);
    if (!parsedExec) continue;
    const target = [parsedExec.command, ...parsedExec.args].join(' ');

    const iconPath = resolveLinuxIconPath(entry.Icon, options);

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
      iconPath,
      execCommand: parsedExec.command,
      execArgs: parsedExec.args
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
  const visitedDirs = new Set<string>();
  for (const dir of dirs) {
    listFilesRecursive(
      dir,
      (file) => file.endsWith('.lnk') || file.endsWith('.appref-ms'),
      shortcutFiles,
      { approvedRoots: dirs, visitedDirs }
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
