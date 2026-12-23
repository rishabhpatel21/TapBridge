"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.menuItemLabel = exports.moveButtonLabel = exports.menuTitle = exports.menuPlacement = exports.menuHeight = exports.MENU_ANCHOR_GAP_PX = exports.MENU_EDGE_PX = exports.MENU_PADDING_PX = exports.MENU_ITEM_GAP_PX = exports.MENU_ITEM_HEIGHT_PX = exports.MENU_TITLE_HEIGHT_PX = exports.MENU_WIDTH_PX = exports.fallbackApps = exports.buildRunningRows = exports.firstLetter = exports.resultNotice = exports.modalNotice = exports.closeSheetCopy = exports.cardSummary = exports.rowStateText = exports.pruneStillOpen = exports.markStillOpen = exports.orderRunningApps = exports.shouldPollRunning = exports.currentScreenId = exports.runningMoveMessage = exports.moveOffered = exports.runningActionMessage = exports.runningListMessage = exports.sameManage = exports.parseManage = exports.parseRunningResult = exports.parseRunningApps = exports.SEE_WHATS_OPEN = exports.STILL_OPEN_TEXT = exports.CLOSING_OFF_NOTICE = exports.BOTH_OFF_NOTICE = exports.MOVING_OFF_NOTICE = exports.UNREACHABLE_NOTICE = exports.UPDATE_PC_NOTICE = exports.RUNNING_POLL_MS = exports.MAX_RUNNING_APPS = void 0;
const screens_1 = require("./screens");
exports.MAX_RUNNING_APPS = 50;
/** How often the pop-up asks the PC for a fresh list while it is open. */
exports.RUNNING_POLL_MS = 4000;
const MAX_ID_LENGTH = 128;
const MAX_NAME_LENGTH = 60;
exports.UPDATE_PC_NOTICE = 'Switching and closing apps needs the latest TapBridge on a Windows PC.';
exports.UNREACHABLE_NOTICE = "Couldn't reach your PC. Try again.";
exports.MOVING_OFF_NOTICE = 'Moving windows is off. To use it, turn on "Move windows" in TapBridge Settings on your PC.';
exports.BOTH_OFF_NOTICE = 'Closing apps and moving windows are off. To use them, turn on "Close apps" and "Move windows" in TapBridge Settings on your PC.';
exports.CLOSING_OFF_NOTICE = 'Closing apps is off. To use it, turn on "Close apps" in TapBridge Settings on your PC.';
exports.STILL_OPEN_TEXT = 'Still open. Check your PC.';
exports.SEE_WHATS_OPEN = "See what's open";
const STATES = ['front', 'open', 'minimised'];
const ACTIONS = ['focus', 'close', 'force_close', 'move'];
const CODES = [
    'closing_off',
    'not_running',
    'still_open',
    'blocked',
    'cooldown',
    'failed',
    'moving_off',
    'fullscreen',
    'screen_missing'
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
    // A move has its own message: it needs a screen.
    if (action === 'move')
        return null;
    if (action !== 'focus' && !manage.close)
        return null;
    return { type: 'running.action', payload: { action, id } };
};
exports.runningActionMessage = runningActionMessage;
/** Whether the PC offers moving open apps and has at least two screens to choose from. */
const moveOffered = (manage, screens) => manage?.move === true && manage.screens === true && screens.length >= 2;
exports.moveOffered = moveOffered;
/** The move request, or null unless moving is offered and the screen is one the PC listed. */
const runningMoveMessage = (manage, screens, id, screenId) => {
    if (!(0, exports.moveOffered)(manage, screens))
        return null;
    if (!screens.some((screen) => screen.id === screenId))
        return null;
    return { type: 'running.action', payload: { action: 'move', id, screenId } };
};
exports.runningMoveMessage = runningMoveMessage;
/** The first of the app's screens that the PC lists, or null. */
const currentScreenId = (app, screens) => {
    for (const id of app.screenIds ?? []) {
        if (screens.some((screen) => screen.id === id))
            return id;
    }
    return null;
};
exports.currentScreenId = currentScreenId;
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
const modalNotice = (manage, screens = []) => {
    if (!manage)
        return exports.UPDATE_PC_NOTICE;
    // Moving is only talked about when it could be used: two screens and a PC that has the switch.
    const movingOff = manage.move === false && manage.screens === true && screens.length >= 2;
    if (manage.close)
        return movingOff ? exports.MOVING_OFF_NOTICE : null;
    return movingOff ? exports.BOTH_OFF_NOTICE : exports.CLOSING_OFF_NOTICE;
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
        showMove: (0, exports.moveOffered)(manage, screens) && !flagged,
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
exports.MENU_WIDTH_PX = 256;
exports.MENU_TITLE_HEIGHT_PX = 36;
exports.MENU_ITEM_HEIGHT_PX = 42;
exports.MENU_ITEM_GAP_PX = 4;
exports.MENU_PADDING_PX = 8;
exports.MENU_EDGE_PX = 16;
exports.MENU_ANCHOR_GAP_PX = 9;
/** The menu's own height for a number of screens, before any limit by the window. */
const menuHeight = (itemCount) => exports.MENU_TITLE_HEIGHT_PX +
    itemCount * exports.MENU_ITEM_HEIGHT_PX +
    Math.max(0, itemCount - 1) * exports.MENU_ITEM_GAP_PX +
    exports.MENU_PADDING_PX;
exports.menuHeight = menuHeight;
const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));
/**
 * Where the pop-over goes. Portrait: right edge on the row's right edge, 9 under the button, or
 * above it when there is no room below. Landscape: beside the row, to the right for a row in the
 * left half and to the left for a row in the right half, or to the other side when only that side
 * has room. When neither side of the row has room (a narrow or centred dialog in a wide window, or
 * a single column), it is placed like portrait instead of covering the row. Always 16 inside the
 * window; when it does not fit, it gets the room there is (maxHeight) and scrolls.
 */
const menuPlacement = (input) => {
    const { button, row, window, insets, itemCount, landscape } = input;
    const minLeft = insets.left + exports.MENU_EDGE_PX;
    const maxLeft = window.width - insets.right - exports.MENU_EDGE_PX - exports.MENU_WIDTH_PX;
    const minTop = insets.top + exports.MENU_EDGE_PX;
    const maxBottom = window.height - insets.bottom - exports.MENU_EDGE_PX;
    const wanted = (0, exports.menuHeight)(itemCount);
    const available = Math.max(0, maxBottom - minTop);
    const roomRight = maxLeft + exports.MENU_WIDTH_PX - (row.x + row.width + exports.MENU_ANCHOR_GAP_PX);
    const roomLeft = row.x - exports.MENU_ANCHOR_GAP_PX - minLeft;
    const fitsRight = roomRight >= exports.MENU_WIDTH_PX;
    const fitsLeft = roomLeft >= exports.MENU_WIDTH_PX;
    if (landscape && (fitsRight || fitsLeft)) {
        const preferRight = row.x + row.width / 2 < window.width / 2;
        const toTheRight = preferRight ? fitsRight : !fitsLeft;
        const left = clamp(toTheRight
            ? row.x + row.width + exports.MENU_ANCHOR_GAP_PX
            : row.x - exports.MENU_ANCHOR_GAP_PX - exports.MENU_WIDTH_PX, minLeft, maxLeft);
        const height = Math.min(wanted, available);
        const top = clamp(row.y, minTop, maxBottom - height);
        return { left, top, maxHeight: height, width: exports.MENU_WIDTH_PX };
    }
    const left = clamp(row.x + row.width - exports.MENU_WIDTH_PX, minLeft, maxLeft);
    const below = button.y + button.height + exports.MENU_ANCHOR_GAP_PX;
    const roomBelow = maxBottom - below;
    const roomAbove = button.y - exports.MENU_ANCHOR_GAP_PX - minTop;
    if (wanted <= roomBelow)
        return { left, top: below, maxHeight: wanted, width: exports.MENU_WIDTH_PX };
    if (wanted <= roomAbove) {
        return {
            left,
            top: button.y - exports.MENU_ANCHOR_GAP_PX - wanted,
            maxHeight: wanted,
            width: exports.MENU_WIDTH_PX
        };
    }
    // Neither side has room for all of it: take the larger side and scroll.
    if (roomBelow >= roomAbove) {
        return { left, top: below, maxHeight: Math.max(0, roomBelow), width: exports.MENU_WIDTH_PX };
    }
    return {
        left,
        top: minTop,
        maxHeight: Math.max(0, roomAbove),
        width: exports.MENU_WIDTH_PX
    };
};
exports.menuPlacement = menuPlacement;
/** The menu's title: "MOVE DISCORD TO". The view cuts it to one line. */
const menuTitle = (name) => `MOVE ${name.toUpperCase()} TO`;
exports.menuTitle = menuTitle;
const moveButtonLabel = (name) => `Move ${name} to another screen`;
exports.moveButtonLabel = moveButtonLabel;
/** "Screen 2, here now" / "Screen 1, main". */
const menuItemLabel = (screen, here) => `Screen ${screen.number}${here ? ', here now' : screen.main ? ', main' : ''}`;
exports.menuItemLabel = menuItemLabel;
