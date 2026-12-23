import { spawn, type ChildProcess } from 'child_process';
import { buildHelperCommand } from './windowsScript';
import type { HelperSnapshot, MoveAnswer, MoveCommand, PlacementHelper } from './windowPlacement';

export const HELPER_ANSWER_TIMEOUT_MS = 8_000;
const MAX_LINE_BYTES = 1024 * 1024;

type Pending = {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

type SpawnFn = (
  file: string,
  args: string[],
  options: { env: NodeJS.ProcessEnv; windowsHide: boolean; stdio: ['pipe', 'pipe', 'ignore'] }
) => ChildProcess;

export type ProcessHelperDeps = { spawnFn?: SpawnFn; answerTimeoutMs?: number };

/**
 * The long-lived PowerShell helper. One JSON line goes in per command and one comes out. If it
 * stays silent past the timeout, it is killed and every waiting command fails. It never outlives
 * this server: its stdin closes with it and the process also ends on a failed write.
 */
export const createProcessHelper = (deps: ProcessHelperDeps = {}): PlacementHelper => {
  const spawnFn = deps.spawnFn ?? (spawn as unknown as SpawnFn);
  const timeoutMs = deps.answerTimeoutMs ?? HELPER_ANSWER_TIMEOUT_MS;
  const command = buildHelperCommand();
  const child = spawnFn(command.file, command.args, {
    env: { ...process.env, ...command.env },
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore']
  });
  const pending = new Map<number, Pending>();
  const waitingForReady: { resolve: () => void; reject: (error: Error) => void }[] = [];
  let ready = false;
  let dead = false;
  let nextId = 1;
  let buffer = '';
  let chain: Promise<unknown> = Promise.resolve();

  const kill = (reason: string): void => {
    if (dead) return;
    dead = true;
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    }
    pending.clear();
    for (const waiter of waitingForReady.splice(0)) waiter.reject(new Error(reason));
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
      for (const waiter of waitingForReady.splice(0)) waiter.resolve();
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
    if (buffer.length > MAX_LINE_BYTES) {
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

  const send = (body: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const step = chain.then(
      () =>
        new Promise<Record<string, unknown>>((resolve, reject) => {
          if (dead) {
            reject(new Error('Helper ended'));
            return;
          }
          const id = nextId++;
          const timer = setTimeout(() => kill('Helper did not answer'), timeoutMs);
          pending.set(id, { resolve, reject, timer });
          try {
            child.stdin?.write(`${JSON.stringify({ ...body, id })}\n`);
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
        if (dead) reject(new Error('Helper ended'));
        else if (ready) resolve();
        else waitingForReady.push({ resolve, reject });
      }),
    list: async (): Promise<HelperSnapshot> => {
      const answer = await send({ cmd: 'list' });
      return { windows: answer.windows as never, screens: answer.screens };
    },
    move: async (move: MoveCommand): Promise<MoveAnswer> => {
      const answer = await send({ cmd: 'move', ...move });
      return {
        status: typeof answer.status === 'string' ? answer.status : 'failed',
        aligned: answer.aligned === true
      };
    },
    alive: () => !dead,
    close: () => kill('Helper closed')
  };
};
