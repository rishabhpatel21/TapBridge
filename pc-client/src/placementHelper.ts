import { buildHelperCommand } from './windowsScript';
import { createLineHelper, type LineHelperSpawn } from './powershellLineHelper';
import type { HelperSnapshot, MoveAnswer, MoveCommand, PlacementHelper } from './windowPlacement';

export const HELPER_ANSWER_TIMEOUT_MS = 8_000;
const MAX_LINE_BYTES = 1024 * 1024;

export type ProcessHelperDeps = { spawnFn?: LineHelperSpawn; answerTimeoutMs?: number };

/**
 * The long-lived PowerShell helper for window placement: list the windows and screens, move a
 * window. The line protocol, the queue and the timeout live in `powershellLineHelper.ts`.
 */
export const createProcessHelper = (deps: ProcessHelperDeps = {}): PlacementHelper => {
  const helper = createLineHelper({
    command: buildHelperCommand(),
    answerTimeoutMs: deps.answerTimeoutMs ?? HELPER_ANSWER_TIMEOUT_MS,
    maxLineBytes: MAX_LINE_BYTES,
    spawnFn: deps.spawnFn
  });
  return {
    ready: helper.ready,
    list: async (): Promise<HelperSnapshot> => {
      const answer = await helper.request({ cmd: 'list' });
      return { windows: answer.windows as never, screens: answer.screens };
    },
    move: async (move: MoveCommand): Promise<MoveAnswer> => {
      const answer = await helper.request({ cmd: 'move', ...move });
      return {
        status: typeof answer.status === 'string' ? answer.status : 'failed',
        aligned: answer.aligned === true
      };
    },
    alive: helper.alive,
    close: helper.close
  };
};
