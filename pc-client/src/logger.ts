import fs from 'fs';
import path from 'path';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogFields = Record<string, unknown>;
export type LogFormat = 'text' | 'json';

export type LogRecord = {
  ts: Date;
  level: LogLevel;
  component: string;
  message: string;
  fields?: LogFields;
};

export type LogSink = (line: string, level: LogLevel) => void;

export const LOG_FILE_NAME = 'tapbridge.log';
export const DEFAULT_MAX_LOG_BYTES = 5 * 1024 * 1024;
export const DEFAULT_MAX_LOG_FILES = 5;
const MAX_FIELD_VALUE_LENGTH = 300;
const LEVEL_RANK: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const SENSITIVE_KEY = /secret|nonce|proof|token|password|passphrase|hmac|key|credential/i;
const REDACTED = '[redacted]';
const ANSI_RESET = '\x1b[0m';
const LEVEL_COLOR: Record<LogLevel, string> = {
  debug: '\x1b[90m',
  info: '\x1b[32m',
  warn: '\x1b[33m',
  error: '\x1b[31m'
};

export const parseLogLevel = (value: string | undefined, fallback: LogLevel = 'info'): LogLevel => {
  const normalized = value?.trim().toLowerCase();
  return normalized && normalized in LEVEL_RANK ? (normalized as LogLevel) : fallback;
};

export const parseLogFormat = (value: string | undefined): LogFormat =>
  value?.trim().toLowerCase() === 'json' ? 'json' : 'text';

/** Removes control characters so client-controlled text cannot forge log lines. */
export const sanitizeText = (value: string): string =>
  value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

const stringifyValue = (value: unknown): string => {
  if (value instanceof Error) return sanitizeText(value.message);
  if (typeof value === 'string') return sanitizeText(value);
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return String(value);
  }
  try {
    return sanitizeText(JSON.stringify(value) ?? String(value));
  } catch {
    return '[unserializable]';
  }
};

export const redactFields = (fields: LogFields): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    const text = SENSITIVE_KEY.test(key) ? REDACTED : stringifyValue(value);
    out[sanitizeText(key)] =
      text.length > MAX_FIELD_VALUE_LENGTH ? `${text.slice(0, MAX_FIELD_VALUE_LENGTH)}...` : text;
  }
  return out;
};

const formatFieldValue = (value: string): string =>
  /^[^\s"=]+$/.test(value) ? value : JSON.stringify(value);

export const formatRecord = (
  record: LogRecord,
  options: { format: LogFormat; color: boolean }
): string => {
  const message = sanitizeText(record.message);
  const fields = record.fields ? redactFields(record.fields) : {};
  const iso = record.ts.toISOString();
  if (options.format === 'json') {
    return JSON.stringify({
      ts: iso,
      level: record.level,
      component: record.component,
      message,
      ...fields
    });
  }
  const level = record.level.toUpperCase().padEnd(5);
  const coloredLevel = options.color ? `${LEVEL_COLOR[record.level]}${level}${ANSI_RESET}` : level;
  const pairs = Object.entries(fields).map(([k, v]) => `${k}=${formatFieldValue(v)}`);
  const head = `${iso} ${coloredLevel} ${record.component.padEnd(9)} ${message}`;
  return pairs.length > 0 ? `${head} ${pairs.join(' ')}` : head;
};

/** Appends lines to a file and rotates it by size, keeping a fixed number of old files. */
export class RotatingFileWriter {
  private size = 0;

  constructor(
    private readonly filePath: string,
    private readonly maxBytes = DEFAULT_MAX_LOG_BYTES,
    private readonly maxFiles = DEFAULT_MAX_LOG_FILES
  ) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    try {
      this.size = fs.statSync(filePath).size;
    } catch {
      this.size = 0;
    }
  }

  write(line: string): void {
    const data = `${line}\n`;
    const bytes = Buffer.byteLength(data);
    if (this.size > 0 && this.size + bytes > this.maxBytes) this.rotate();
    fs.appendFileSync(this.filePath, data, { mode: 0o600 });
    this.size += bytes;
  }

  private rotate(): void {
    const oldest = `${this.filePath}.${this.maxFiles - 1}`;
    fs.rmSync(oldest, { force: true });
    for (let i = this.maxFiles - 2; i >= 1; i -= 1) {
      const from = `${this.filePath}.${i}`;
      if (fs.existsSync(from)) fs.renameSync(from, `${this.filePath}.${i + 1}`);
    }
    if (this.maxFiles > 1) fs.renameSync(this.filePath, `${this.filePath}.1`);
    else fs.rmSync(this.filePath, { force: true });
    this.size = 0;
  }
}

export type LoggerOptions = {
  level?: LogLevel;
  format?: LogFormat;
  color?: boolean;
  /** Terminal sink; defaults to stdout (stderr for errors). Pass null to disable. */
  consoleSink?: LogSink | null;
  now?: () => Date;
};

export class Logger {
  private level: LogLevel;
  private readonly format: LogFormat;
  private readonly color: boolean;
  private readonly consoleSink: LogSink | null;
  private readonly now: () => Date;
  private fileWriter: RotatingFileWriter | null = null;

  constructor(options: LoggerOptions = {}) {
    this.level = options.level ?? 'info';
    this.format = options.format ?? 'text';
    this.color = options.color ?? false;
    this.now = options.now ?? (() => new Date());
    this.consoleSink =
      options.consoleSink === undefined
        ? (line, level) => {
            (level === 'error' ? process.stderr : process.stdout).write(`${line}\n`);
          }
        : options.consoleSink;
  }

  setLevel(level: LogLevel): void {
    this.level = level;
  }

  /** Starts writing plain (uncolored) lines to `<dir>/tapbridge.log` with rotation. */
  enableFileLogging(dir: string, maxBytes?: number, maxFiles?: number): void {
    this.fileWriter = new RotatingFileWriter(path.join(dir, LOG_FILE_NAME), maxBytes, maxFiles);
  }

  debug(component: string, message: string, fields?: LogFields): void {
    this.emit('debug', component, message, fields);
  }
  info(component: string, message: string, fields?: LogFields): void {
    this.emit('info', component, message, fields);
  }
  warn(component: string, message: string, fields?: LogFields): void {
    this.emit('warn', component, message, fields);
  }
  error(component: string, message: string, fields?: LogFields): void {
    this.emit('error', component, message, fields);
  }

  private emit(level: LogLevel, component: string, message: string, fields?: LogFields): void {
    if (LEVEL_RANK[level] < LEVEL_RANK[this.level]) return;
    const record: LogRecord = { ts: this.now(), level, component, message, fields };
    this.consoleSink?.(formatRecord(record, { format: this.format, color: this.color }), level);
    if (!this.fileWriter) return;
    try {
      this.fileWriter.write(formatRecord(record, { format: this.format, color: false }));
    } catch {
      this.fileWriter = null; // never let logging take the server down
    }
  }
}

export const createLoggerFromEnv = (env: NodeJS.ProcessEnv = process.env): Logger =>
  new Logger({
    level: parseLogLevel(env.TAPBRIDGE_LOG_LEVEL),
    format: parseLogFormat(env.TAPBRIDGE_LOG_FORMAT),
    color: Boolean(process.stdout.isTTY) && env.NO_COLOR === undefined
  });
