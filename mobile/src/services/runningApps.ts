import type {
  ClientMessage,
  RunningApp,
  RunningAppAction,
  RunningAppState,
  RunningResult,
  RunningResultCode,
  Screen
} from '../types/ws';
import { parseScreenIds, screenSuffix } from './screens';

/**
 * What the PC said it can do with open apps. Null means it did not say, so it cannot. `screens`
 * is set when it can also list its screens and identify them; an older PC app never sets it.
 */
export type RunningManage = { close: boolean; screens?: true; move?: boolean } | null;

export const MAX_RUNNING_APPS = 50;
/** How often the pop-up asks the PC for a fresh list while it is open. */
export const RUNNING_POLL_MS = 4000;
const MAX_ID_LENGTH = 128;
const MAX_NAME_LENGTH = 60;

export const UPDATE_PC_NOTICE =
  'Switching and closing apps needs the latest TapBridge on a Windows PC.';
export const UNREACHABLE_NOTICE = "Couldn't reach your PC. Try again.";
export const CLOSING_OFF_NOTICE =
  'Closing apps is off. To use it, turn on "Close apps" in TapBridge Settings on your PC.';
export const STILL_OPEN_TEXT = 'Still open. Check your PC.';
export const SEE_WHATS_OPEN = "See what's open";

const STATES: readonly RunningAppState[] = ['front', 'open', 'minimised'];
const ACTIONS: readonly RunningAppAction[] = ['focus', 'close', 'force_close'];
const CODES: readonly RunningResultCode[] = [
  'closing_off',
  'not_running',
  'still_open',
  'blocked',
  'cooldown',
  'failed'
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Keeps well formed apps, drops repeats, allows one app in front and at most 50 apps. */
export const parseRunningApps = (value: unknown): RunningApp[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const apps: RunningApp[] = [];
  let frontTaken = false;
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const { id, appId, name, state, windows, screenIds } = entry;
    if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID_LENGTH) continue;
    if (typeof name !== 'string' || name.trim().length === 0) continue;
    if (!STATES.includes(state as RunningAppState) || seen.has(id)) continue;
    seen.add(id);
    let kept = state as RunningAppState;
    if (kept === 'front') {
      if (frontTaken) kept = 'open';
      frontTaken = true;
    }
    const count = typeof windows === 'number' && Number.isFinite(windows) ? Math.floor(windows) : 1;
    const screens = parseScreenIds(screenIds);
    apps.push({
      id,
      ...(typeof appId === 'string' && appId.length > 0 && appId.length <= MAX_ID_LENGTH
        ? { appId }
        : {}),
      name: name.trim().slice(0, MAX_NAME_LENGTH),
      state: kept,
      windows: Math.max(1, count),
      ...(screens ? { screenIds: screens } : {})
    });
    if (apps.length >= MAX_RUNNING_APPS) break;
  }
  return apps;
};

export const parseRunningResult = (value: unknown): RunningResult | null => {
  if (!isRecord(value)) return null;
  const { action, id, ok, code, message } = value;
  if (!ACTIONS.includes(action as RunningAppAction)) return null;
  if (typeof id !== 'string' || typeof ok !== 'boolean' || typeof message !== 'string') return null;
  const known = CODES.includes(code as RunningResultCode);
  return {
    action: action as RunningAppAction,
    id,
    ok,
    ...(known ? { code: code as RunningResultCode } : {}),
    message
  };
};

export const parseManage = (value: unknown): RunningManage =>
  isRecord(value) && typeof value.close === 'boolean'
    ? {
        close: value.close,
        ...(value.screens === true ? { screens: true as const } : {}),
        ...(typeof value.move === 'boolean' ? { move: value.move } : {})
      }
    : null;

/** Whether two answers say the same thing, so an unchanged one does not redraw anything. */
export const sameManage = (a: RunningManage, b: RunningManage): boolean =>
  a === b ||
  (a !== null && b !== null && a.close === b.close && a.screens === b.screens && a.move === b.move);

// ----------------------------------------------------------------------------- messages

/** The list request, or null when the PC did not say it can manage apps (older PC apps). */
export const runningListMessage = (manage: RunningManage): ClientMessage | null =>
  manage ? { type: 'running.list' } : null;

export const runningActionMessage = (
  manage: RunningManage,
  action: RunningAppAction,
  id: string
): ClientMessage | null => {
  if (!manage) return null;
  if (action !== 'focus' && !manage.close) return null;
  return { type: 'running.action', payload: { action, id } };
};

export const shouldPollRunning = (input: {
  open: boolean;
  connected: boolean;
  appActive: boolean;
  manage: RunningManage;
}): boolean => input.open && input.connected && input.appActive && input.manage !== null;

// ------------------------------------------------------------------------------- order

/**
 * The app in front goes first. The others keep the order they had, so a list that is being
 * tapped does not jump around. New apps go last. `order` is what to pass in next time.
 */
export const orderRunningApps = (
  apps: RunningApp[],
  previous: string[]
): { apps: RunningApp[]; order: string[] } => {
  const known = previous.filter((id) => apps.some((app) => app.id === id));
  const added = apps.filter((app) => !known.includes(app.id)).map((app) => app.id);
  const order = [...known, ...added];
  const byId = new Map(apps.map((app) => [app.id, app]));
  const inOrder = order.map((id) => byId.get(id) as RunningApp);
  const front = inOrder.filter((app) => app.state === 'front');
  const rest = inOrder.filter((app) => app.state !== 'front');
  return { apps: [...front, ...rest], order };
};

// ---------------------------------------------------------------------------- still open

export const markStillOpen = (marks: string[], id: string): string[] =>
  marks.includes(id) ? marks : [...marks, id];

/** Marks go away when the app has left the list. Returns the same array when nothing changed. */
export const pruneStillOpen = (marks: string[], apps: RunningApp[]): string[] => {
  const kept = marks.filter((id) => apps.some((app) => app.id === id));
  return kept.length === marks.length ? marks : kept;
};

// ------------------------------------------------------------------------------- text

/** With two or more screens, a row also says which screen the app is on. */
export const rowStateText = (
  app: RunningApp,
  stillOpen: boolean,
  screens: Screen[] = []
): string => {
  if (stillOpen) return STILL_OPEN_TEXT;
  const suffix = screenSuffix(app, screens);
  if (app.state === 'front') return `On top${suffix}`;
  if (app.state === 'minimised') return `Minimised${suffix}`;
  return `${app.windows > 1 ? `Open · ${app.windows} windows` : 'Open'}${suffix}`;
};

export const cardSummary = (names: string[], canManage: boolean): string | null => {
  if (names.length === 0) return canManage ? SEE_WHATS_OPEN : null;
  const shown = names.slice(0, 2).join(' · ');
  return names.length > 2 ? `${shown} +${names.length - 2}` : shown;
};

export const closeSheetCopy = (app: RunningApp): { title: string; body: string } => {
  const body = `Close lets ${app.name} ask you to save first. Force close ends it right away, and unsaved work is lost.`;
  return {
    title: `Close ${app.name}?`,
    body: app.windows > 1 ? `${body} This closes all ${app.windows} windows.` : body
  };
};

/** The line under the list: why buttons are missing. Null when everything is on. */
export const modalNotice = (manage: RunningManage): string | null => {
  if (!manage) return UPDATE_PC_NOTICE;
  return manage.close ? null : CLOSING_OFF_NOTICE;
};

/** A failed action is told in the pop-up. A close that left the app open is shown on its row. */
export const resultNotice = (result: RunningResult | null): string | null => {
  if (!result || result.ok || result.code === 'still_open') return null;
  return result.message;
};

export const firstLetter = (name: string): string => {
  const letter = Array.from(name.trim())[0];
  return letter ? letter.toLocaleUpperCase() : '?';
};

// ------------------------------------------------------------------------------- rows

export type RunningRow = {
  id: string;
  /** What to look the icon up by. */
  iconId: string;
  name: string;
  stateText: string;
  tone: 'front' | 'normal' | 'danger';
  onTop: boolean;
  canFocus: boolean;
  showClose: boolean;
  showForceClose: boolean;
  label: string;
};

export const buildRunningRows = (
  apps: RunningApp[],
  manage: RunningManage,
  stillOpen: string[],
  screens: Screen[] = []
): RunningRow[] =>
  apps.map((app) => {
    const flagged = stillOpen.includes(app.id);
    const stateText = rowStateText(app, flagged, screens);
    const canClose = manage?.close === true;
    return {
      id: app.id,
      iconId: app.appId ?? app.id,
      name: app.name,
      stateText,
      tone: flagged ? 'danger' : app.state === 'front' ? 'front' : 'normal',
      onTop: !flagged && app.state === 'front',
      canFocus: manage !== null,
      showClose: canClose && !flagged,
      showForceClose: canClose && flagged,
      label: `${app.name}, ${stateText}`
    };
  });

/** Without manage the phone can only show what it already knows is running. */
export const fallbackApps = (items: { id: string; name: string }[]): RunningApp[] =>
  items.map((item) => ({
    id: item.id,
    appId: item.id,
    name: item.name,
    state: 'open',
    windows: 1
  }));
