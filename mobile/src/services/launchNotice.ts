/** How a banner under the launcher header is worded and coloured, and how long it stays. */
export type NoticeTone = 'success' | 'warning' | 'error';

/** `id` is new for every notice shown, so a repeat of the same words is still a new notice. */
export type LauncherNotice = { id: number; text: string; tone: NoticeTone };

export const SUCCESS_NOTICE_MS = 4_000;
export const PROBLEM_NOTICE_MS = 8_000;

/** Success clears quickly. Warnings and errors stay longer so they can be read. */
export const noticeDurationMs = (tone: NoticeTone): number =>
  tone === 'success' ? SUCCESS_NOTICE_MS : PROBLEM_NOTICE_MS;

/** A scene is a success only when every tile launched and nothing was left out or failed. */
export const sceneNoticeTone = (
  result: { launched: readonly string[]; failed: readonly string[] },
  total: number
): NoticeTone =>
  result.failed.length === 0 && result.launched.length === total ? 'success' : 'warning';

/** A scene that launched cleanly but could not place every window is still worth a second look. */
export const withMoveProblems = (tone: NoticeTone, moveProblems: number): NoticeTone =>
  tone === 'success' && moveProblems > 0 ? 'warning' : tone;

/** A notice covers a failed launch status, so closing the banner closes the notice first. The
 * status is dismissed only when it is what the banner shows. */
export const dismissTarget = (hasNotice: boolean): 'notice' | 'status' =>
  hasNotice ? 'notice' : 'status';
