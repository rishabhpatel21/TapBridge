import type { SceneRunResult } from './scenes';

/** The PC's answer to one launch, kept by `request id`. `seq` grows with every answer. */
export type LaunchAnswerEntry = { seq: number; requestId: string; outcome: 'accepted' | 'failed' };

export const MAX_LAUNCH_ANSWERS = 64;

/** Adds an answer with the next `seq`, keeping the newest `MAX_LAUNCH_ANSWERS`. */
export const addLaunchAnswer = (
  answers: readonly LaunchAnswerEntry[],
  requestId: string,
  outcome: LaunchAnswerEntry['outcome']
): LaunchAnswerEntry[] => {
  const seq = (answers[answers.length - 1]?.seq ?? 0) + 1;
  return [...answers, { seq, requestId, outcome }].slice(-MAX_LAUNCH_ANSWERS);
};

/**
 * Tiles the PC refused to open. `requestItems` maps the request id of each launch this scene sent
 * to its tile. Answers for other launches, and answers that say the launch worked, are ignored.
 */
export const refusedTileIds = (
  answers: readonly LaunchAnswerEntry[],
  requestItems: ReadonlyMap<string, string>
): Set<string> => {
  const refused = new Set<string>();
  for (const answer of answers) {
    if (answer.outcome !== 'failed') continue;
    const tileId = requestItems.get(answer.requestId);
    if (tileId !== undefined) refused.add(tileId);
  }
  return refused;
};

/** Moves the refused tiles from launched to failed. A tile already failed stays where it is. */
export const applyRefusals = (
  result: SceneRunResult,
  refused: ReadonlySet<string>
): SceneRunResult => {
  if (refused.size === 0) return result;
  return {
    launched: result.launched.filter((id) => !refused.has(id)),
    failed: [...result.failed, ...result.launched.filter((id) => refused.has(id))]
  };
};
