import { spawn, type ChildProcess } from 'child_process';

export type LineHelperCommand = { file: string; args: string[]; env: Record<string, string> };

export type LineHelperSpawn = (
  file: string,
  args: string[],
  options: { env: NodeJS.ProcessEnv; windowsHide: boolean; stdio: ['pipe', 'pipe', 'ignore'] }
) => ChildProcess;

export type LineHelperOptions = {
  command: LineHelperCommand;
  /** How long one request may wait for its answer before the helper is killed. */
  answerTimeoutMs: number;
  /** Longest output line accepted, in characters. A longer one kills the helper. */
  maxLineBytes: number;
  /** Optional limit for the ready line. Without it, `ready()` waits until the helper ends. */
  readyTimeoutMs?: number;
  spawnFn?: LineHelperSpawn;
};

/**
 * Why a request failed. `sent` tells the caller whether the request line may already have reached
 * the helper: when it is false, nothing ran, so the same request can safely go to a new helper.
 */
export class LineHelperError extends Error {
  readonly sent: boolean;

  constructor(message: string, sent: boolean) {
    super(message);
    this.name = 'LineHelperError';
    this.sent = sent;
  }
}

export type LineHelper = {
  /** Resolves once the helper has printed its ready line. */
  ready(): Promise<void>;
  /** Sends one JSON request (an `id` is added) and resolves with the JSON line that answers it. */
  request(body: Record<string, unknown>): Promise<Record<string, unknown>>;
  alive(): boolean;
  close(): void;
};

type Pending = {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

/**
 * Windows PowerShell 5.1 reads its standard input in the console code page, so any character
 * outside ASCII would be mangled. Writing it as a \uXXXX escape keeps the line pure ASCII while
 * the JSON still means the same text.
 */
export const toAsciiJson = (value: unknown): string =>
  JSON.stringify(value).replace(
    /[\u0080-\uffff]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`
  );

/**
 * A long-lived PowerShell helper that speaks one JSON line per request and per answer. Requests
 * run one at a time. If the helper stays silent past the timeout, sends a line that is too long,
 * crashes or ends, it is killed and every waiting request fails. It never outlives this server:
 * its stdin closes with it, and the process also ends on a failed write.
 */
export const createLineHelper = (options: LineHelperOptions): LineHelper => {
  const spawnFn = options.spawnFn ?? (spawn as unknown as LineHelperSpawn);
  const { command, answerTimeoutMs, maxLineBytes, readyTimeoutMs } = options;
  const child = spawnFn(command.file, command.args, {
    env: { ...process.env, ...command.env },
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore']
  });
  const pending = new Map<number, Pending>();
  const waitingForReady: {
    resolve: () => void;
    reject: (error: Error) => void;
    timer?: ReturnType<typeof setTimeout>;
  }[] = [];
  let ready = false;
  let dead = false;
  let nextId = 1;
  let buffer = '';
  let chain: Promise<unknown> = Promise.resolve();

  const settleWaiters = (settle: (waiter: (typeof waitingForReady)[number]) => void): void => {
    for (const waiter of waitingForReady.splice(0)) {
      if (waiter.timer) clearTimeout(waiter.timer);
      settle(waiter);
    }
  };

  const kill = (reason: string): void => {
    if (dead) return;
    dead = true;
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new LineHelperError(reason, true));
    }
    pending.clear();
    settleWaiters((waiter) => waiter.reject(new LineHelperError(reason, false)));
    try {
      child.stdin?.end();
    } catch {
      // Already closed.
    }
    try {
      child.kill();
    } catch {
      // Already gone.
    }
  };

  const onLine = (line: string): void => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return;
    }
    if (typeof parsed !== 'object' || parsed === null) return;
    const message = parsed as Record<string, unknown>;
    if (message.ready === true) {
      ready = true;
      settleWaiters((waiter) => waiter.resolve());
      return;
    }
    const id = message.id;
    if (typeof id !== 'number') return;
    const entry = pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(id);
    entry.resolve(message);
  };

  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (chunk: string) => {
    buffer += chunk;
    if (buffer.length > maxLineBytes) {
      kill('Helper output too large');
      return;
    }
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      const line = buffer
        .slice(0, index)
        .replace(/^\uFEFF/, '')
        .trim();
      buffer = buffer.slice(index + 1);
      if (line) onLine(line);
      index = buffer.indexOf('\n');
    }
  });
  child.on('error', () => kill('Helper failed'));
  child.on('exit', () => kill('Helper ended'));
  child.stdin?.on('error', () => kill('Helper input closed'));

  const request = (body: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const step = chain.then(
      () =>
        new Promise<Record<string, unknown>>((resolve, reject) => {
          if (dead) {
            reject(new LineHelperError('Helper ended', false));
            return;
          }
          const id = nextId++;
          const timer = setTimeout(() => kill('Helper did not answer'), answerTimeoutMs);
          pending.set(id, { resolve, reject, timer });
          try {
            child.stdin?.write(`${toAsciiJson({ ...body, id })}\n`);
          } catch {
            kill('Helper input closed');
          }
        })
    );
    chain = step.catch(() => undefined);
    return step;
  };

  return {
    ready: () =>
      new Promise<void>((resolve, reject) => {
        if (dead) {
          reject(new LineHelperError('Helper ended', false));
          return;
        }
        if (ready) {
          resolve();
          return;
        }
        const waiter: (typeof waitingForReady)[number] = { resolve, reject };
        if (readyTimeoutMs !== undefined) {
          waiter.timer = setTimeout(() => kill('Helper did not become ready'), readyTimeoutMs);
        }
        waitingForReady.push(waiter);
      }),
    request,
    alive: () => !dead,
    close: () => kill('Helper closed')
  };
};
