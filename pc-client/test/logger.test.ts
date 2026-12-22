import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  LOG_FILE_NAME,
  Logger,
  RotatingFileWriter,
  formatRecord,
  parseLogFormat,
  parseLogLevel,
  redactFields,
  sanitizeText
} from '../src/logger';

const fixedNow = () => new Date('2026-12-16T09:25:01.123Z');
const makeDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-log-'));

const capture = (options: ConstructorParameters<typeof Logger>[0] = {}) => {
  const lines: string[] = [];
  const logger = new Logger({ now: fixedNow, consoleSink: (line) => lines.push(line), ...options });
  return { logger, lines };
};

test('text format is one aligned line with key=value fields', () => {
  const { logger, lines } = capture();
  logger.info('auth', 'Device connected', { device: 'Pixel 7', ip: '192.168.1.20' });
  assert.deepEqual(lines, [
    '2026-12-16T09:25:01.123Z INFO  auth      Device connected device="Pixel 7" ip=192.168.1.20'
  ]);
});

test('json format emits one object per line', () => {
  const { logger, lines } = capture({ format: 'json' });
  logger.warn('launch', 'Launch failed', { app: 'Chrome' });
  assert.deepEqual(JSON.parse(lines[0]), {
    ts: '2026-12-16T09:25:01.123Z',
    level: 'warn',
    component: 'launch',
    message: 'Launch failed',
    app: 'Chrome'
  });
});

test('levels below the threshold are dropped', () => {
  const { logger, lines } = capture({ level: 'warn' });
  logger.debug('server', 'd');
  logger.info('server', 'i');
  logger.warn('server', 'w');
  logger.error('server', 'e');
  assert.equal(lines.length, 2);
  logger.setLevel('debug');
  logger.debug('server', 'd');
  assert.equal(lines.length, 3);
});

test('sensitive field names are redacted and never printed', () => {
  const fields = redactFields({
    secret: 'abc123',
    nonce: 'n',
    proof: 'p',
    authToken: 't',
    masterKey: 'k',
    hmac: 'h',
    device: 'ok'
  });
  assert.equal(fields.device, 'ok');
  for (const key of ['secret', 'nonce', 'proof', 'authToken', 'masterKey', 'hmac']) {
    assert.equal(fields[key], '[redacted]');
  }
  const { logger, lines } = capture();
  logger.info('auth', 'x', { secret: 'topsecretvalue' });
  assert.ok(!lines[0].includes('topsecretvalue'));
});

test('control characters cannot forge extra log lines', () => {
  assert.equal(sanitizeText('a\r\nINFO fake\u001b[31m'), 'a INFO fake [31m');
  const { logger, lines } = capture();
  logger.info('auth', 'name', { device: 'evil\n2026 INFO forged' });
  assert.equal(lines.length, 1);
  assert.ok(!lines[0].includes('\n'));
});

test('errors are logged by message, long values are truncated', () => {
  const out = redactFields({ error: new Error('boom'), big: 'x'.repeat(1000) });
  assert.equal(out.error, 'boom');
  assert.ok(out.big.length < 400);
});

test('color is applied only when enabled', () => {
  const record = { ts: fixedNow(), level: 'error' as const, component: 'server', message: 'm' };
  assert.ok(formatRecord(record, { format: 'text', color: true }).includes('\x1b[31m'));
  assert.ok(!formatRecord(record, { format: 'text', color: false }).includes('\x1b['));
});

test('env parsing falls back safely', () => {
  assert.equal(parseLogLevel('DEBUG'), 'debug');
  assert.equal(parseLogLevel('nonsense'), 'info');
  assert.equal(parseLogLevel(undefined), 'info');
  assert.equal(parseLogFormat('json'), 'json');
  assert.equal(parseLogFormat('xml'), 'text');
});

test('file logging writes plain lines and rotates by size', () => {
  const dir = makeDir();
  const { logger } = capture({ color: true });
  logger.enableFileLogging(dir, 300, 3);
  for (let i = 0; i < 20; i += 1) logger.info('server', `line number ${i}`);
  const names = fs.readdirSync(dir).sort();
  assert.deepEqual(names, [LOG_FILE_NAME, `${LOG_FILE_NAME}.1`, `${LOG_FILE_NAME}.2`]);
  const current = fs.readFileSync(path.join(dir, LOG_FILE_NAME), 'utf8');
  assert.ok(!current.includes('\x1b['));
  assert.ok(current.includes('line number 19'));
});

test('writer resumes the size of an existing file', () => {
  const dir = makeDir();
  const file = path.join(dir, LOG_FILE_NAME);
  fs.writeFileSync(file, 'x'.repeat(100));
  const writer = new RotatingFileWriter(file, 150, 2);
  writer.write('y'.repeat(100));
  assert.ok(fs.existsSync(`${file}.1`));
});

test('an unwritable log directory disables the file sink without throwing', () => {
  const dir = makeDir();
  const blocker = path.join(dir, 'file');
  fs.writeFileSync(blocker, 'x');
  const { logger, lines } = capture();
  assert.throws(() => logger.enableFileLogging(path.join(blocker, 'logs')));
  logger.info('server', 'still works');
  assert.equal(lines.length, 1);
});
