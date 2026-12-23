import type { LaunchOutcome } from '../types/pairing';

export type LaunchFeedback = 'accepted' | 'failed';

/**
 * What a tile shows for the PC's answer to a launch. The answer carries no tile id, so it belongs
 * to the tile that was tapped last and is still waiting. 'unknown' and an answer with nothing
 * waiting show nothing.
 */
export const launchFeedbackFor = (
  pendingId: string | null,
  outcome: LaunchOutcome
): { id: string; result: LaunchFeedback } | null => {
  if (!pendingId) return null;
  if (outcome === 'accepted' || outcome === 'failed') return { id: pendingId, result: outcome };
  return null;
};
