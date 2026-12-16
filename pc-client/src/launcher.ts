import fs from 'fs';
import net from 'net';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { DiscoveredAppInternal } from './appDiscovery';
import { isShellInvocation, parseDesktopExec, parseWindowsArguments } from './execParser';
import { ClientMessage, LaunchOutcome, LauncherItem, ServerConfig } from './types';

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const APP_URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const WIN_SHELL_META_RE = /[&|;><^%`"\r\n]/;
const POSIX_SHELL_META_RE = /[;|&><`$()\r\n]/;
const UNC_PATH_RE = /^(\\\\|\/\/)|^\\\\\?\\UNC\\/i;
const MAX_URL_LENGTH = 2048;

export type ResolvedAppLauncher = {
  kind: 'app';
  id: string;
  name: string;
  command: string;
  args: string[];
  source: 'config' | 'discovered';
};

export type ResolvedWebsiteLauncher = {
  kind: 'website';
  id: string;
  name: string;
  url: string;
  source: 'config' | 'validated_url';
};

export type ResolvedLauncher = ResolvedAppLauncher | ResolvedWebsiteLauncher;

export type ResolveResult = { ok: true; launcher: ResolvedLauncher } | { ok: false; error: string };

export type LaunchResult = {
  status: LaunchOutcome;
  code?: string;
  message: string;
};

export type WindowsShortcutTarget = {
  targetPath: string;
  arguments: string;
  workingDirectory: string;
};

export type WebsiteUrlPolicy = {
  allowLoopback?: boolean;
  allowPrivateNetwork?: boolean;
  allowLinkLocal?: boolean;
  allowUnspecified?: boolean;
};

export type ExecutionDeps = {
  platform?: NodeJS.Platform;
  spawnFn?: typeof spawn;
  existsSync?: (targetPath: string) => boolean;
  resolveWindowsShortcut?: (lnkPath: string) => Promise<WindowsShortcutTarget | null>;
  spawnObserveMs?: number;
  allowPrivateNetworkWebsites?: boolean;
};

type NetworkClass = 'public' | 'loopback' | 'private' | 'link-local' | 'unspecified';

const classifyIpv4Octets = (a: number, b: number): NetworkClass => {
  if (a === 0) return 'unspecified';
  if (a === 127) return 'loopback';
  if (a === 169 && b === 254) return 'link-local';
  if (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  ) {
    return 'private';
  }
  return 'public';
};

const classifyHostname = (rawHost: string): NetworkClass => {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();

  if (host === 'localhost' || host.endsWith('.localhost') || host === 'localhost.localdomain') {
    return 'loopback';
  }

  if (net.isIPv4(host)) {
    const [a, b] = host.split('.').map(Number);
    return classifyIpv4Octets(a, b);
  }

  if (net.isIPv6(host)) {
    if (host === '::1' || host === '0:0:0:0:0:0:0:1') return 'loopback';
    if (host === '::' || host === '0:0:0:0:0:0:0:0') return 'unspecified';

    // Handle IPv4-mapped IPv6 addresses in dotted or hex form (::ffff:7f00:1).
    const dottedMapped = host.match(/^::ffff:(\d+)\.(\d+)\.(\d+)\.(\d+)$/i);
    if (dottedMapped) {
      return classifyIpv4Octets(Number(dottedMapped[1]), Number(dottedMapped[2]));
    }
    const hexMapped = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (hexMapped) {
      const hi = parseInt(hexMapped[1], 16);
      return classifyIpv4Octets((hi >> 8) & 0xff, hi & 0xff);
    }

    if (/^fe[89ab][0-9a-f]:/i.test(host) || /^fe[89ab][0-9a-f]$/i.test(host)) {
      return 'link-local';
    }
    if (/^f[cd][0-9a-f]{2}:/i.test(host)) {
      return 'private';
    }
    return 'public';
  }

  if (!host.includes('.')) {
    return 'private';
  }

  return 'public';
};

/**
 * Validates an HTTP or HTTPS website URL using `new URL()`, rejecting control characters,
 * embedded credentials, missing hostnames, unsupported schemes, and disallowed network targets.
 */
export const validateWebsiteUrl = (
  rawTarget: string,
  policy: WebsiteUrlPolicy = {}
): { ok: true; url: string } | { ok: false; error: string } => {
  if (typeof rawTarget !== 'string') {
    return { ok: false, error: 'Invalid URL' };
  }
  if (rawTarget.length === 0 || rawTarget.length > MAX_URL_LENGTH) {
    return { ok: false, error: 'Invalid URL' };
  }
  if (CONTROL_CHAR_RE.test(rawTarget) || rawTarget.trim() !== rawTarget) {
    return { ok: false, error: 'Invalid URL' };
  }

  // Reject raw `@` in authority even when username/password are empty (e.g. https://@host).
  const schemeIdx = rawTarget.indexOf('://');
  if (schemeIdx !== -1) {
    const afterScheme = rawTarget.slice(schemeIdx + 3);
    const authorityEnd = afterScheme.search(/[/?#]/);
    const authority = authorityEnd === -1 ? afterScheme : afterScheme.slice(0, authorityEnd);
    if (authority.includes('@')) {
      return { ok: false, error: 'URL credentials are not allowed' };
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(rawTarget);
  } catch {
    return { ok: false, error: 'Invalid URL' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Unsupported URL protocol' };
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, error: 'URL credentials are not allowed' };
  }
  if (!parsed.hostname) {
    return { ok: false, error: 'Invalid URL' };
  }

  const netClass = classifyHostname(parsed.hostname);
  if (netClass === 'loopback' && !policy.allowLoopback) {
    return { ok: false, error: 'Loopback URLs are not allowed' };
  }
  if (netClass === 'unspecified' && !policy.allowUnspecified) {
    return { ok: false, error: 'Unspecified network URLs are not allowed' };
  }
  if (netClass === 'link-local' && !policy.allowLinkLocal) {
    return { ok: false, error: 'Link-local URLs are not allowed' };
  }
  if (netClass === 'private' && !policy.allowPrivateNetwork) {
    return { ok: false, error: 'Private-network URLs are not allowed' };
  }

  return { ok: true, url: parsed.toString() };
};

/**
 * Ensures discovered application IDs never collide with configured launcher IDs.
 */
export const disambiguateDiscoveredApps = (
  discovered: DiscoveredAppInternal[],
  configuredLaunchers: LauncherItem[]
): DiscoveredAppInternal[] => {
  const usedIds = new Set(configuredLaunchers.map((item) => item.id));
  return discovered.map((app) => {
    let candidate = app.id;
    if (usedIds.has(candidate)) {
      let suffix = 1;
      while (usedIds.has(`${app.id}-discovered-${suffix}`)) {
        suffix += 1;
      }
      candidate = `${app.id}-discovered-${suffix}`;
    }
    usedIds.add(candidate);
    return candidate === app.id ? app : { ...app, id: candidate };
  });
};

/**
 * Resolves a validated client launch request strictly from PC-side trusted configuration,
 * verified discovery results, or (when explicitly enabled) a strictly validated HTTP(S) URL.
 */
export const resolveLauncher = (
  message: ClientMessage,
  options: { config: ServerConfig; discoveredApps: DiscoveredAppInternal[] }
): ResolveResult => {
  if (message.type !== 'launch') {
    return { ok: false, error: 'Invalid launch message' };
  }

  const { id, kind, target, name } = message.payload;

  if (
    (id !== undefined && CONTROL_CHAR_RE.test(id)) ||
    (target !== undefined && CONTROL_CHAR_RE.test(target)) ||
    (name !== undefined && CONTROL_CHAR_RE.test(name))
  ) {
    return { ok: false, error: 'Invalid launch characters' };
  }

  const configured = id ? options.config.launchers.find((item) => item.id === id) : undefined;
  const discovered = id ? options.discoveredApps.find((app) => app.id === id) : undefined;

  if (kind === 'app') {
    if (!id || id.trim().length === 0) {
      return { ok: false, error: 'Application ID is required' };
    }

    // Never allow a URL target on an application launch request to bypass app authorization.
    if (target !== undefined) {
      const trimmedTarget = target.trim();
      if (
        validateWebsiteUrl(trimmedTarget, {
          allowLoopback: true,
          allowPrivateNetwork: true,
          allowLinkLocal: true,
          allowUnspecified: true
        }).ok ||
        (!trimmedTarget.startsWith('shell:AppsFolder\\') &&
          APP_URL_SCHEME_RE.test(trimmedTarget) &&
          !/^[a-zA-Z]:/.test(trimmedTarget))
      ) {
        return { ok: false, error: 'URL targets are not allowed for application launches' };
      }
      if (!trimmedTarget.startsWith('shell:AppsFolder\\') && /[;|&><`$()]/.test(trimmedTarget)) {
        return { ok: false, error: 'Invalid application target' };
      }
    }

    if (configured) {
      if (configured.kind !== 'app') {
        return { ok: false, error: 'Launcher kind mismatch' };
      }
      return {
        ok: true,
        launcher: {
          kind: 'app',
          id: configured.id,
          name: configured.name,
          command: configured.target,
          args: [...(configured.args ?? [])],
          source: 'config'
        }
      };
    }

    if (discovered) {
      return {
        ok: true,
        launcher: {
          kind: 'app',
          id: discovered.id,
          name: discovered.name,
          command: discovered.execCommand ?? discovered.target,
          args: [...(discovered.execArgs ?? [])],
          source: 'discovered'
        }
      };
    }

    return { ok: false, error: 'Launcher not allowed' };
  }

  // kind === 'website'
  if (configured) {
    if (configured.kind !== 'website') {
      return { ok: false, error: 'Launcher kind mismatch' };
    }
    const configuredUrl = validateWebsiteUrl(configured.target, {
      allowLoopback: true,
      allowPrivateNetwork: true,
      allowLinkLocal: true,
      allowUnspecified: true
    });
    if (!configuredUrl.ok) {
      return { ok: false, error: 'Invalid configured website URL' };
    }
    if (target !== undefined) {
      const clientUrl = validateWebsiteUrl(target, {
        allowLoopback: true,
        allowPrivateNetwork: true,
        allowLinkLocal: true,
        allowUnspecified: true
      });
      if (!clientUrl.ok || clientUrl.url !== configuredUrl.url) {
        return { ok: false, error: 'Configured launcher ID mismatch' };
      }
    }
    return {
      ok: true,
      launcher: {
        kind: 'website',
        id: configured.id,
        name: configured.name,
        url: configuredUrl.url,
        source: 'config'
      }
    };
  }

  if (discovered) {
    return { ok: false, error: 'Launcher kind mismatch' };
  }

  if (options.config.allowUnregisteredWebsites !== true) {
    return { ok: false, error: 'Unregistered websites are not allowed' };
  }

  if (!target) {
    return { ok: false, error: 'Invalid URL' };
  }
  const validated = validateWebsiteUrl(target, {
    allowLoopback: false,
    allowUnspecified: false,
    allowLinkLocal: false,
    allowPrivateNetwork: options.config.allowPrivateNetworkWebsites === true
  });
  if (!validated.ok) {
    return { ok: false, error: validated.error };
  }

  return {
    ok: true,
    launcher: {
      kind: 'website',
      id: id ?? 'website',
      name: name ?? validated.url,
      url: validated.url,
      source: 'validated_url'
    }
  };
};

const WINDOWS_RESOLVE_SHORTCUT_PS = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$lnkPath = $env:TAPBRIDGE_SHORTCUT_PATH
if (-not (Test-Path -LiteralPath $lnkPath)) { exit 2 }
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($lnkPath)
[PSCustomObject]@{
  targetPath = $shortcut.TargetPath
  arguments = $shortcut.Arguments
  workingDirectory = $shortcut.WorkingDirectory
} | ConvertTo-Json -Compress
`;

export const defaultResolveWindowsShortcut = (
  lnkPath: string
): Promise<WindowsShortcutTarget | null> => {
  const encoded = Buffer.from(WINDOWS_RESOLVE_SHORTCUT_PS, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      {
        env: { ...process.env, TAPBRIDGE_SHORTCUT_PATH: lnkPath },
        timeout: 10_000,
        windowsHide: true
      },
      (error, stdout) => {
        if (error || !stdout.trim()) {
          resolve(null);
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim()) as Partial<WindowsShortcutTarget>;
          resolve({
            targetPath: typeof parsed.targetPath === 'string' ? parsed.targetPath : '',
            arguments: typeof parsed.arguments === 'string' ? parsed.arguments : '',
            workingDirectory:
              typeof parsed.workingDirectory === 'string' ? parsed.workingDirectory : ''
          });
        } catch {
          resolve(null);
        }
      }
    );
  });
};

type SpawnMode = 'direct' | 'handler' | 'shell-delegated';

const spawnDetachedSafe = (
  command: string,
  args: string[],
  options: {
    label: string;
    mode: SpawnMode;
    cwd?: string;
    windowsHide?: boolean;
  },
  deps: ExecutionDeps
): Promise<LaunchResult> => {
  const spawnFn = deps.spawnFn ?? spawn;
  const observeMs = deps.spawnObserveMs ?? (options.mode === 'handler' ? 250 : 150);

  return new Promise((resolve) => {
    let settled = false;
    let spawned = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let childRef: ReturnType<typeof spawn> | null = null;

    const noop = () => {};

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (childRef) {
        childRef.removeListener('error', onError);
        childRef.removeListener('exit', onExit);
        childRef.removeListener('spawn', onSpawn);
        // Keep a silent error listener so late post-settlement child errors cannot crash Node.
        childRef.on('error', noop);
      }
    };

    const settle = (result: LaunchResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const successResult = (): LaunchResult => {
      if (options.mode === 'shell-delegated') {
        return {
          status: 'unknown',
          message: `Delegated ${options.label} to OS shell; actual startup could not be confirmed`
        };
      }
      if (options.mode === 'handler') {
        return {
          status: 'accepted',
          message: `Handed off ${options.label} to OS launcher (startup not confirmed)`
        };
      }
      return {
        status: 'accepted',
        message: `Launch accepted for ${options.label}`
      };
    };

    const onError = (err: NodeJS.ErrnoException) => {
      settle({
        status: 'failed',
        code: err.code,
        message: err.message || 'Failed to launch process'
      });
    };

    const onExit = (code: number | null) => {
      if (options.mode === 'shell-delegated') {
        // Explorer shell delegation may exit 1 after handing off to the active Shell host.
        if (spawned) {
          settle(successResult());
        } else {
          settle({
            status: 'failed',
            message: `Shell delegation exited with code ${code ?? 'unknown'}`
          });
        }
        return;
      }
      if (code !== null && code !== 0) {
        settle({ status: 'failed', message: `Process exited with code ${code}` });
      } else if (spawned) {
        settle(successResult());
      }
    };

    const onSpawn = () => {
      spawned = true;
      try {
        childRef?.unref();
      } catch {
        // ignore unref failure in mocks
      }
      if (options.mode === 'shell-delegated' || observeMs <= 0) {
        settle(successResult());
        return;
      }
      timer = setTimeout(() => {
        settle(successResult());
      }, observeMs);
    };

    try {
      const sanitizedEnv = { ...process.env };
      delete sanitizedEnv.TAPBRIDGE_MASTER_KEY;
      delete sanitizedEnv.TAPBRIDGE_DATA_DIR;
      delete sanitizedEnv.TAPBRIDGE_CONFIG;
      delete sanitizedEnv.ELECTRON_RUN_AS_NODE;
      childRef = spawnFn(command, args, {
        detached: true,
        stdio: 'ignore',
        shell: false,
        cwd: options.cwd,
        windowsHide: options.windowsHide,
        env: sanitizedEnv
      });
    } catch (err) {
      const e = err as NodeJS.ErrnoException;
      settle({
        status: 'failed',
        code: e.code,
        message: e.message || 'Failed to launch process'
      });
      return;
    }

    childRef.on('error', onError);
    childRef.on('exit', onExit);
    childRef.on('spawn', onSpawn);
  });
};

const hasInvalidArgChars = (args: string[]) => args.some((arg) => CONTROL_CHAR_RE.test(arg));

export const isUncPath = (targetPath: string) => UNC_PATH_RE.test(targetPath.trim());

const executeWindowsApp = async (
  launcher: ResolvedAppLauncher,
  deps: ExecutionDeps
): Promise<LaunchResult> => {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const resolveShortcut = deps.resolveWindowsShortcut ?? defaultResolveWindowsShortcut;
  const command = launcher.command.trim();

  if (!command || CONTROL_CHAR_RE.test(command) || hasInvalidArgChars(launcher.args)) {
    return { status: 'failed', message: 'Invalid Windows application target' };
  }
  if (isUncPath(command)) {
    return { status: 'failed', message: 'UNC executable paths are not allowed' };
  }

  if (command.startsWith('shell:AppsFolder\\')) {
    const appId = command.slice('shell:AppsFolder\\'.length);
    if (!appId) {
      return { status: 'failed', message: 'Invalid Windows AppID' };
    }
    return spawnDetachedSafe(
      'explorer.exe',
      [command],
      { label: launcher.name, mode: 'shell-delegated' },
      deps
    );
  }

  if (/\.lnk$/i.test(command)) {
    if (!existsSync(command)) {
      return { status: 'failed', code: 'ENOENT', message: `Shortcut not found: ${command}` };
    }
    const resolved = await resolveShortcut(command);
    if (!resolved) {
      return {
        status: 'failed',
        code: 'ENOENT',
        message: `Failed to resolve shortcut: ${command}`
      };
    }
    if (!resolved.targetPath) {
      return spawnDetachedSafe(
        'explorer.exe',
        [command],
        { label: launcher.name, mode: 'shell-delegated' },
        deps
      );
    }
    const targetPath = resolved.targetPath.trim();
    if (isUncPath(targetPath)) {
      return { status: 'failed', message: 'UNC shortcut targets are not allowed' };
    }
    if (CONTROL_CHAR_RE.test(targetPath) || WIN_SHELL_META_RE.test(targetPath)) {
      return { status: 'failed', message: 'Invalid shortcut target path' };
    }
    if (!path.win32.isAbsolute(targetPath) || !existsSync(targetPath)) {
      return {
        status: 'failed',
        code: 'ENOENT',
        message: `Shortcut target not found: ${targetPath}`
      };
    }
    if (isShellInvocation(targetPath, [])) {
      return { status: 'failed', message: 'Shell interpreter shortcut targets are not allowed' };
    }
    const parsedArgs = parseWindowsArguments(resolved.arguments);
    if (parsedArgs === null) {
      return { status: 'failed', message: 'Invalid shortcut arguments' };
    }
    const cwd =
      resolved.workingDirectory &&
      !isUncPath(resolved.workingDirectory) &&
      existsSync(resolved.workingDirectory)
        ? resolved.workingDirectory
        : undefined;
    return spawnDetachedSafe(
      targetPath,
      [...parsedArgs, ...launcher.args],
      { label: launcher.name, mode: 'direct', cwd },
      deps
    );
  }

  if (/\.appref-ms$/i.test(command)) {
    if (!existsSync(command)) {
      return { status: 'failed', code: 'ENOENT', message: `Shortcut not found: ${command}` };
    }
    return spawnDetachedSafe(
      'rundll32.exe',
      ['dfshim.dll,ShOpenVerbShortcut', command],
      { label: launcher.name, mode: 'handler' },
      deps
    );
  }

  if (WIN_SHELL_META_RE.test(command)) {
    return { status: 'failed', message: 'Invalid Windows command characters' };
  }
  if (isShellInvocation(command, launcher.args)) {
    return { status: 'failed', message: 'Shell interpreter invocations are not allowed' };
  }
  if ((command.includes('\\') || command.includes('/')) && !existsSync(command)) {
    return { status: 'failed', code: 'ENOENT', message: `Executable not found: ${command}` };
  }

  return spawnDetachedSafe(command, launcher.args, { label: launcher.name, mode: 'direct' }, deps);
};

const executeMacApp = async (
  launcher: ResolvedAppLauncher,
  deps: ExecutionDeps
): Promise<LaunchResult> => {
  const existsSync = deps.existsSync ?? fs.existsSync;
  const command = launcher.command.trim();

  if (!command || CONTROL_CHAR_RE.test(command) || hasInvalidArgChars(launcher.args)) {
    return { status: 'failed', message: 'Invalid macOS application target' };
  }
  if (command.startsWith('-')) {
    return { status: 'failed', message: 'Invalid macOS application target' };
  }
  if (isShellInvocation(command, launcher.args)) {
    return { status: 'failed', message: 'Shell interpreter invocations are not allowed' };
  }
  if (command.includes('/') && !existsSync(command)) {
    return { status: 'failed', code: 'ENOENT', message: `Application not found: ${command}` };
  }

  const openArgs =
    command.endsWith('.app') || !command.includes('/')
      ? ['-a', command, ...(launcher.args.length > 0 ? ['--args', ...launcher.args] : [])]
      : [command, ...(launcher.args.length > 0 ? ['--args', ...launcher.args] : [])];

  return spawnDetachedSafe('open', openArgs, { label: launcher.name, mode: 'handler' }, deps);
};

const executeLinuxApp = async (
  launcher: ResolvedAppLauncher,
  deps: ExecutionDeps
): Promise<LaunchResult> => {
  const existsSync = deps.existsSync ?? fs.existsSync;
  let command = launcher.command.trim();
  let args = [...launcher.args];

  if (!command || CONTROL_CHAR_RE.test(command) || hasInvalidArgChars(args)) {
    return { status: 'failed', message: 'Invalid Linux application target' };
  }

  if (launcher.source === 'config' && args.length === 0 && /\s/.test(command)) {
    const parsed = parseDesktopExec(command);
    if (!parsed) {
      return { status: 'failed', message: 'Invalid Linux command' };
    }
    command = parsed.command;
    args = parsed.args;
  }

  if (POSIX_SHELL_META_RE.test(command)) {
    return { status: 'failed', message: 'Shell metacharacters are not allowed' };
  }
  if (isShellInvocation(command, args)) {
    return { status: 'failed', message: 'Shell interpreter invocations are not allowed' };
  }
  if (command.includes('/') && !existsSync(command)) {
    return { status: 'failed', code: 'ENOENT', message: `Executable not found: ${command}` };
  }

  return spawnDetachedSafe(command, args, { label: launcher.name, mode: 'direct' }, deps);
};

/**
 * Executes a resolved launcher on the current (or injected) platform without shell execution.
 */
export const executeLauncher = async (
  launcher: ResolvedLauncher,
  deps: ExecutionDeps = {}
): Promise<LaunchResult> => {
  const platform = deps.platform ?? process.platform;

  if (launcher.kind === 'website') {
    const validated = validateWebsiteUrl(launcher.url, {
      allowLoopback: launcher.source === 'config',
      allowPrivateNetwork:
        launcher.source === 'config' || Boolean(deps.allowPrivateNetworkWebsites),
      allowLinkLocal: launcher.source === 'config',
      allowUnspecified: launcher.source === 'config'
    });
    if (!validated.ok) {
      return { status: 'failed', message: validated.error };
    }
    switch (platform) {
      case 'win32':
        return spawnDetachedSafe(
          'rundll32.exe',
          ['url.dll,FileProtocolHandler', validated.url],
          { label: launcher.name, mode: 'handler' },
          deps
        );
      case 'darwin':
        return spawnDetachedSafe(
          'open',
          [validated.url],
          { label: launcher.name, mode: 'handler' },
          deps
        );
      default:
        return spawnDetachedSafe(
          'xdg-open',
          [validated.url],
          { label: launcher.name, mode: 'handler' },
          deps
        );
    }
  }

  switch (platform) {
    case 'win32':
      return executeWindowsApp(launcher, deps);
    case 'darwin':
      return executeMacApp(launcher, deps);
    default:
      return executeLinuxApp(launcher, deps);
  }
};
