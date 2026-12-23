"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.fallbackApps = exports.buildRunningRows = exports.firstLetter = exports.resultNotice = exports.modalNotice = exports.closeSheetCopy = exports.cardSummary = exports.rowStateText = exports.pruneStillOpen = exports.markStillOpen = exports.orderRunningApps = exports.shouldPollRunning = exports.runningActionMessage = exports.runningListMessage = exports.sameManage = exports.parseManage = exports.parseRunningResult = exports.parseRunningApps = exports.SEE_WHATS_OPEN = exports.STILL_OPEN_TEXT = exports.CLOSING_OFF_NOTICE = exports.UNREACHABLE_NOTICE = exports.UPDATE_PC_NOTICE = exports.RUNNING_POLL_MS = exports.MAX_RUNNING_APPS = void 0;
const screens_1 = require("./screens");
exports.MAX_RUNNING_APPS = 50;
/** How often the pop-up asks the PC for a fresh list while it is open. */
exports.RUNNING_POLL_MS = 4000;
const MAX_ID_LENGTH = 128;
const MAX_NAME_LENGTH = 60;
exports.UPDATE_PC_NOTICE = 'Switching and closing apps needs the latest TapBridge on a Windows PC.';
exports.UNREACHABLE_NOTICE = "Couldn't reach your PC. Try again.";
exports.CLOSING_OFF_NOTICE = 'Closing apps is off. To use it, turn on "Close apps" in TapBridge Settings on your PC.';
exports.STILL_OPEN_TEXT = 'Still open. Check your PC.';
exports.SEE_WHATS_OPEN = "See what's open";
const STATES = ['front', 'open', 'minimised'];
const ACTIONS = ['focus', 'close', 'force_close'];
const CODES = [
    'closing_off',
    'not_running',
    'still_open',
    'blocked',
    'cooldown',
    'failed'
];
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** Keeps well formed apps, drops repeats, allows one app in front and at most 50 apps. */
const parseRunningApps = (value) => {
    if (!Array.isArray(value))
        return [];
    const seen = new Set();
    const apps = [];
    let frontTaken = false;
    for (const entry of value) {
        if (!isRecord(entry))
            continue;
        const { id, appId, name, state, windows, screenIds } = entry;
        if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID_LENGTH)
            continue;
        if (typeof name !== 'string' || name.trim().length === 0)
            continue;
        if (!STATES.includes(state) || seen.has(id))
            continue;
        seen.add(id);
        let kept = state;
        if (kept === 'front') {
            if (frontTaken)
                kept = 'open';
            frontTaken = true;
        }
        const count = typeof windows === 'number' && Number.isFinite(windows) ? Math.floor(windows) : 1;
        const screens = (0, screens_1.parseScreenIds)(screenIds);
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
        if (apps.length >= exports.MAX_RUNNING_APPS)
            break;
    }
    return apps;
};
exports.parseRunningApps = parseRunningApps;
const parseRunningResult = (value) => {
    if (!isRecord(value))
        return null;
    const { action, id, ok, code, message } = value;
    if (!ACTIONS.includes(action))
        return null;
    if (typeof id !== 'string' || typeof ok !== 'boolean' || typeof message !== 'string')
        return null;
    const known = CODES.includes(code);
    return {
        action: action,
        id,
        ok,
        ...(known ? { code: code } : {}),
        message
    };
};
exports.parseRunningResult = parseRunningResult;
const parseManage = (value) => isRecord(value) && typeof value.close === 'boolean'
    ? {
        close: value.close,
        ...(value.screens === true ? { screens: true } : {}),
        ...(typeof value.move === 'boolean' ? { move: value.move } : {})
    }
    : null;
exports.parseManage = parseManage;
/** Whether two answers say the same thing, so an unchanged one does not redraw anything. */
const sameManage = (a, b) => a === b ||
    (a !== null && b !== null && a.close === b.close && a.screens === b.screens && a.move === b.move);
exports.sameManage = sameManage;
// ----------------------------------------------------------------------------- messages
/** The list request, or null when the PC did not say it can manage apps (older PC apps). */
const runningListMessage = (manage) => manage ? { type: 'running.list' } : null;
exports.runningListMessage = runningListMessage;
const runningActionMessage = (manage, action, id) => {
    if (!manage)
        return null;
    if (action !== 'focus' && !manage.close)
        return null;
    return { type: 'running.action', payload: { action, id } };
};
exports.runningActionMessage = runningActionMessage;
const shouldPollRunning = (input) => input.open && input.connected && input.appActive && input.manage !== null;
exports.shouldPollRunning = shouldPollRunning;
// ------------------------------------------------------------------------------- order
/**
 * The app in front goes first. The others keep the order they had, so a list that is being
 * tapped does not jump around. New apps go last. `order` is what to pass in next time.
 */
const orderRunningApps = (apps, previous) => {
    const known = previous.filter((id) => apps.some((app) => app.id === id));
    const added = apps.filter((app) => !known.includes(app.id)).map((app) => app.id);
    const order = [...known, ...added];
    const byId = new Map(apps.map((app) => [app.id, app]));
    const inOrder = order.map((id) => byId.get(id));
    const front = inOrder.filter((app) => app.state === 'front');
    const rest = inOrder.filter((app) => app.state !== 'front');
    return { apps: [...front, ...rest], order };
};
exports.orderRunningApps = orderRunningApps;
// ---------------------------------------------------------------------------- still open
const markStillOpen = (marks, id) => marks.includes(id) ? marks : [...marks, id];
exports.markStillOpen = markStillOpen;
/** Marks go away when the app has left the list. Returns the same array when nothing changed. */
const pruneStillOpen = (marks, apps) => {
    const kept = marks.filter((id) => apps.some((app) => app.id === id));
    return kept.length === marks.length ? marks : kept;
};
exports.pruneStillOpen = pruneStillOpen;
// ------------------------------------------------------------------------------- text
/** With two or more screens, a row also says which screen the app is on. */
const rowStateText = (app, stillOpen, screens = []) => {
    if (stillOpen)
        return exports.STILL_OPEN_TEXT;
    const suffix = (0, screens_1.screenSuffix)(app, screens);
    if (app.state === 'front')
        return `On top${suffix}`;
    if (app.state === 'minimised')
        return `Minimised${suffix}`;
    return `${app.windows > 1 ? `Open · ${app.windows} windows` : 'Open'}${suffix}`;
};
exports.rowStateText = rowStateText;
const cardSummary = (names, canManage) => {
    if (names.length === 0)
        return canManage ? exports.SEE_WHATS_OPEN : null;
    const shown = names.slice(0, 2).join(' · ');
    return names.length > 2 ? `${shown} +${names.length - 2}` : shown;
};
exports.cardSummary = cardSummary;
const closeSheetCopy = (app) => {
    const body = `Close lets ${app.name} ask you to save first. Force close ends it right away, and unsaved work is lost.`;
    return {
        title: `Close ${app.name}?`,
        body: app.windows > 1 ? `${body} This closes all ${app.windows} windows.` : body
    };
};
exports.closeSheetCopy = closeSheetCopy;
/** The line under the list: why buttons are missing. Null when everything is on. */
const modalNotice = (manage) => {
    if (!manage)
        return exports.UPDATE_PC_NOTICE;
    return manage.close ? null : exports.CLOSING_OFF_NOTICE;
};
exports.modalNotice = modalNotice;
/** A failed action is told in the pop-up. A close that left the app open is shown on its row. */
const resultNotice = (result) => {
    if (!result || result.ok || result.code === 'still_open')
        return null;
    return result.message;
};
exports.resultNotice = resultNotice;
const firstLetter = (name) => {
    const letter = Array.from(name.trim())[0];
    return letter ? letter.toLocaleUpperCase() : '?';
};
exports.firstLetter = firstLetter;
const buildRunningRows = (apps, manage, stillOpen, screens = []) => apps.map((app) => {
    const flagged = stillOpen.includes(app.id);
    const stateText = (0, exports.rowStateText)(app, flagged, screens);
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
exports.buildRunningRows = buildRunningRows;
/** Without manage the phone can only show what it already knows is running. */
const fallbackApps = (items) => items.map((item) => ({
    id: item.id,
    appId: item.id,
    name: item.name,
    state: 'open',
    windows: 1
}));
exports.fallbackApps = fallbackApps;
