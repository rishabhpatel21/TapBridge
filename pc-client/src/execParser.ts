export type ParsedExec = {
  command: string;
  args: string[];
};

export type DesktopExecMetadata = {
  name?: string;
  icon?: string;
  desktopFilePath?: string;
};

const FIELD_CODES = new Set(['f', 'F', 'u', 'U', 'd', 'D', 'n', 'N', 'i', 'c', 'k', 'v', 'm']);
const STRIPPED_FIELD_CODES = new Set(['f', 'F', 'u', 'U', 'd', 'D', 'n', 'N', 'v', 'm']);
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const UNQUOTED_SHELL_META_RE = /[;|&><`$()]/;
const ENV_ASSIGNMENT_RE = /^[A-Za-z_][A-Za-z0-9_]*=.*/;
const DANGEROUS_ENV_VARS = new Set([
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'LD_AUDIT',
  'DYLD_INSERT_LIBRARIES',
  'DYLD_LIBRARY_PATH',
  'BASH_ENV',
  'ENV',
  'IFS'
]);
const SHELL_BINARIES = new Set([
  'sh',
  'bash',
  'dash',
  'zsh',
  'ksh',
  'csh',
  'tcsh',
  'fish',
  'ash',
  'cmd',
  'powershell',
  'pwsh'
]);

const baseExecutableName = (command: string) =>
  (command.split(/[\\/]/).pop() ?? '').toLowerCase().replace(/\.(exe|cmd|bat)$/i, '');

/**
 * Unwraps leading `env` wrapper commands and `KEY=VALUE` environment assignments to identify
 * the actual target executable and its arguments. Returns `null` for unsafe or malformed `env`
 * invocations (such as `env -S`, dangerous loader env vars, or `env` without a target command).
 */
export const unwrapEnvCommand = (command: string, args: string[]): ParsedExec | null => {
  let currentCommand = command;
  let currentArgs = [...args];

  while (baseExecutableName(currentCommand) === 'env') {
    let idx = 0;
    while (idx < currentArgs.length) {
      const arg = currentArgs[idx];
      if (arg === '--') {
        idx += 1;
        break;
      }
      if (arg === '-S' || arg === '--split-string' || arg.startsWith('--split-string=')) {
        return null;
      }
      if (arg === '-i' || arg === '--ignore-environment' || arg === '-0' || arg === '--null') {
        idx += 1;
        continue;
      }
      if (arg === '-u' || arg === '--unset' || arg === '-C' || arg === '--chdir') {
        if (idx + 1 >= currentArgs.length) return null;
        idx += 2;
        continue;
      }
      if (arg.startsWith('--unset=') || arg.startsWith('--chdir=')) {
        idx += 1;
        continue;
      }
      if (arg.startsWith('-')) {
        return null;
      }
      if (ENV_ASSIGNMENT_RE.test(arg)) {
        const varName = arg.slice(0, arg.indexOf('=')).toUpperCase();
        if (DANGEROUS_ENV_VARS.has(varName)) {
          return null;
        }
        idx += 1;
        continue;
      }
      break;
    }

    if (idx >= currentArgs.length) {
      return null;
    }
    currentCommand = currentArgs[idx];
    currentArgs = currentArgs.slice(idx + 1);
  }

  return { command: currentCommand, args: currentArgs };
};

/**
 * Returns true if the command (after unwrapping any `env` prefix) invokes a shell interpreter
 * or an unsafe `env` wrapper.
 */
export const isShellInvocation = (command: string, args: string[]): boolean => {
  const unwrapped = unwrapEnvCommand(command, args);
  if (!unwrapped) return true;
  const base = baseExecutableName(unwrapped.command);
  return SHELL_BINARIES.has(base);
};

/**
 * Unescapes freedesktop Desktop Entry `string` values (`\s`, `\n`, `\t`, `\r`, `\\`).
 */
export const unescapeDesktopString = (raw: string): string => {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === 's') {
        out += ' ';
        i += 1;
        continue;
      }
      if (next === 'n') {
        out += '\n';
        i += 1;
        continue;
      }
      if (next === 't') {
        out += '\t';
        i += 1;
        continue;
      }
      if (next === 'r') {
        out += '\r';
        i += 1;
        continue;
      }
      if (next === '\\') {
        out += '\\';
        i += 1;
        continue;
      }
    }
    out += raw[i];
  }
  return out;
};

/**
 * Parses a freedesktop Desktop Entry `Exec` string into an executable and argument list
 * without invoking a shell. Expands `%i`, `%c`, `%k`, `%%` and strips file/URL field codes.
 */
export const parseDesktopExec = (exec: string, meta?: DesktopExecMetadata): ParsedExec | null => {
  if (typeof exec !== 'string') return null;
  const trimmed = exec.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return null;

  type Token = { value: string; quoted: boolean; hadStrippedCode: boolean; expandIcon?: boolean };
  const tokens: Token[] = [];
  let current = '';
  let inToken = false;
  let inQuotes = false;
  let tokenQuoted = false;
  let tokenHadStrippedCode = false;
  let tokenExpandIcon = false;

  const pushToken = () => {
    if (!inToken) return;
    tokens.push({
      value: current,
      quoted: tokenQuoted,
      hadStrippedCode: tokenHadStrippedCode,
      expandIcon: tokenExpandIcon
    });
    current = '';
    inToken = false;
    tokenQuoted = false;
    tokenHadStrippedCode = false;
    tokenExpandIcon = false;
  };

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];

    if (inQuotes) {
      if (ch === '"') {
        inQuotes = false;
        continue;
      }
      if (ch === '\\') {
        if (i + 1 >= trimmed.length) return null;
        const next = trimmed[i + 1];
        if (next === '"' || next === '`' || next === '$' || next === '\\') {
          current += next;
          i += 1;
          continue;
        }
        return null;
      }
      if (ch === '$' || ch === '`') {
        return null;
      }
      if (ch === '%') {
        if (i + 1 >= trimmed.length) return null;
        const code = trimmed[i + 1];
        i += 1;
        if (code === '%') {
          current += '%';
        } else if (code === 'i') {
          // Per Desktop Entry spec, %i expands to two separate args and cannot appear inside quotes.
          return null;
        } else if (code === 'c') {
          if (meta?.name) current += meta.name;
          else tokenHadStrippedCode = true;
        } else if (code === 'k') {
          if (meta?.desktopFilePath) current += meta.desktopFilePath;
          else tokenHadStrippedCode = true;
        } else if (STRIPPED_FIELD_CODES.has(code)) {
          tokenHadStrippedCode = true;
        } else {
          return null;
        }
        continue;
      }
      current += ch;
      continue;
    }

    if (ch === ' ' || ch === '\t') {
      pushToken();
      continue;
    }

    if (ch === "'") {
      // Unescaped single quotes outside double quotes violate the Desktop Entry Exec spec.
      return null;
    }

    if (UNQUOTED_SHELL_META_RE.test(ch)) {
      return null;
    }

    inToken = true;

    if (ch === '"') {
      inQuotes = true;
      tokenQuoted = true;
      continue;
    }

    if (ch === '\\') {
      if (i + 1 >= trimmed.length) return null;
      const next = trimmed[i + 1];
      current += next;
      i += 1;
      continue;
    }

    if (ch === '%') {
      if (i + 1 >= trimmed.length) return null;
      const code = trimmed[i + 1];
      i += 1;
      if (code === '%') {
        current += '%';
      } else if (code === 'i') {
        const atTokenStart = current.length === 0;
        const atTokenEnd =
          i + 1 >= trimmed.length || trimmed[i + 1] === ' ' || trimmed[i + 1] === '\t';
        if (!atTokenStart || !atTokenEnd) {
          return null;
        }
        tokenExpandIcon = true;
      } else if (code === 'c') {
        if (meta?.name) current += meta.name;
        else tokenHadStrippedCode = true;
      } else if (code === 'k') {
        if (meta?.desktopFilePath) current += meta.desktopFilePath;
        else tokenHadStrippedCode = true;
      } else if (FIELD_CODES.has(code) && STRIPPED_FIELD_CODES.has(code)) {
        tokenHadStrippedCode = true;
      } else {
        return null;
      }
      continue;
    }

    current += ch;
  }

  if (inQuotes) return null;
  pushToken();

  const cleanedArgs: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok.expandIcon) {
      if (meta?.icon) {
        cleanedArgs.push('--icon', meta.icon);
      }
      continue;
    }
    if (tok.value === '' && (!tok.quoted || tok.hadStrippedCode)) {
      continue;
    }
    if (tok.hadStrippedCode && tok.value.endsWith('=')) {
      continue;
    }
    if ((tok.value === '@@' || tok.value === '@@u') && i + 1 < tokens.length) {
      const next = tokens[i + 1];
      const after = tokens[i + 2];
      if (next.hadStrippedCode && next.value === '' && after && after.value === '@@') {
        i += 2;
        continue;
      }
    }
    cleanedArgs.push(tok.value);
  }

  if (cleanedArgs.length === 0) return null;
  const [command, ...args] = cleanedArgs;
  if (!command) return null;
  if (isShellInvocation(command, args)) return null;

  return { command, args };
};

/**
 * Splits a Windows `.lnk` Arguments string using Windows `CommandLineToArgvW` backslash
 * and quoting rules without invoking a shell.
 */
export const parseWindowsArguments = (rawArgs: string): string[] | null => {
  if (!rawArgs || !rawArgs.trim()) return [];
  if (CONTROL_CHAR_RE.test(rawArgs)) return null;

  const args: string[] = [];
  let current = '';
  let inQuotes = false;
  let inToken = false;
  let i = 0;

  while (i < rawArgs.length) {
    const ch = rawArgs[i];

    if (!inQuotes && (ch === ' ' || ch === '\t')) {
      if (inToken) {
        args.push(current);
        current = '';
        inToken = false;
      }
      i += 1;
      continue;
    }

    if (ch === '\\') {
      let backslashes = 0;
      while (i < rawArgs.length && rawArgs[i] === '\\') {
        backslashes += 1;
        i += 1;
      }
      if (i < rawArgs.length && rawArgs[i] === '"') {
        current += '\\'.repeat(Math.floor(backslashes / 2));
        if (backslashes % 2 === 1) {
          current += '"';
          inToken = true;
          i += 1;
        } else {
          if (inQuotes && i + 1 < rawArgs.length && rawArgs[i + 1] === '"') {
            current += '"';
            i += 2;
          } else {
            inQuotes = !inQuotes;
            i += 1;
          }
          inToken = true;
        }
      } else {
        current += '\\'.repeat(backslashes);
        inToken = true;
      }
      continue;
    }

    if (ch === '"') {
      if (inQuotes && i + 1 < rawArgs.length && rawArgs[i + 1] === '"') {
        current += '"';
        i += 2;
      } else {
        inQuotes = !inQuotes;
        i += 1;
      }
      inToken = true;
      continue;
    }

    current += ch;
    inToken = true;
    i += 1;
  }

  if (inQuotes) return null;
  if (inToken) args.push(current);
  return args;
};
