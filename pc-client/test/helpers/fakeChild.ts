import { EventEmitter } from 'events';
import { PassThrough } from 'stream';

/** A stand-in for a spawned PowerShell helper: stdout is ours to write, stdin is recorded. */
export const fakeChild = () => {
  const child = new EventEmitter() as EventEmitter & Record<string, unknown>;
  const stdout = new PassThrough();
  const stdin = new PassThrough();
  const written: string[] = [];
  stdin.on('data', (chunk) => written.push(String(chunk)));
  child.stdout = stdout;
  child.stdin = stdin;
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    child.emit('exit');
    return true;
  };
  return { child, stdout, stdin, written };
};

export type FakeChild = ReturnType<typeof fakeChild>;
