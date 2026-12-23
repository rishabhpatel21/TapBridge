"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hasWaitedOutObsAsk = exports.resetObsAsks = exports.decideObsAsk = exports.INITIAL_OBS_ASKS = exports.shouldRefreshAfterError = exports.obsUiReducer = exports.isPending = exports.canTap = exports.REPLAY_SAVED_TEXT = exports.INITIAL_OBS_UI = exports.shouldCloseConfirm = exports.deriveObsView = exports.shouldPollObs = exports.micOf = exports.runningMs = exports.formatDuration = exports.unavailableIcon = exports.UNSUPPORTED_COPY = exports.WRONG_PASSWORD_HINT = exports.describeObsReason = exports.streamConfirmCopy = exports.needsConfirm = exports.OBS_NOTICE_MS = exports.OBS_PENDING_TIMEOUT_MS = exports.OBS_MAX_RETRIES_PER_CONNECTION = exports.OBS_FIRST_ANSWER_WAIT_MS = exports.OBS_POLL_INTERVAL_MS = void 0;
/** Logic behind the OBS panel on the phone. No React in here, so it can be tested directly. */
exports.OBS_POLL_INTERVAL_MS = 3_000;
/** How long to wait for the PC's first OBS answer before calling its TapBridge too old. */
exports.OBS_FIRST_ANSWER_WAIT_MS = 5_000;
/** An older PC closes the connection after 5 invalid messages, so asks stay well under it. */
exports.OBS_MAX_RETRIES_PER_CONNECTION = 2;
exports.OBS_PENDING_TIMEOUT_MS = 8_000;
exports.OBS_NOTICE_MS = 5_000;
const MS_PER_SECOND = 1_000;
const SECONDS_PER_HOUR = 3_600;
const SECONDS_PER_MINUTE = 60;
/** Starting or ending a stream is visible to other people, so both ways ask first. */
const needsConfirm = (action, _state) => action === 'stream.toggle';
exports.needsConfirm = needsConfirm;
const streamConfirmCopy = (state) => {
    if (state?.streaming) {
        return {
            title: 'End stream?',
            body: 'OBS will stop streaming now. Your viewers will be disconnected.',
            confirmLabel: 'End stream',
            tone: 'danger'
        };
    }
    const scene = state?.currentScene ?? '';
    return {
        title: 'Go live?',
        body: scene
            ? `OBS will start streaming now. Viewers will see your current scene: ${scene}.`
            : 'OBS will start streaming now.',
        confirmLabel: 'Go live',
        tone: 'default'
    };
};
exports.streamConfirmCopy = streamConfirmCopy;
const describeObsReason = (reason) => {
    switch (reason) {
        case 'disabled':
            return {
                title: 'OBS control is off',
                body: 'Turn on Control OBS from phones in TapBridge Settings > OBS Studio on your PC.'
            };
        case 'auth_failed':
            return {
                title: 'OBS refused the password',
                body: 'Update it in TapBridge Settings > OBS Studio on your PC.'
            };
        case 'not_running':
            return {
                title: "OBS isn't running",
                body: 'Open OBS and turn on Tools > WebSocket Server Settings > Enable WebSocket server. Then enter its password in TapBridge on your PC.'
            };
    }
};
exports.describeObsReason = describeObsReason;
exports.WRONG_PASSWORD_HINT = 'Wrong password? Update it in TapBridge Settings > OBS Studio on your PC.';
exports.UNSUPPORTED_COPY = {
    title: 'Update TapBridge on your PC',
    body: 'OBS controls need a newer version of the TapBridge app on your PC.'
};
/** Which picture the unavailable card shows: a lock for a refused password, a monitor for an old PC app. */
const unavailableIcon = (view) => {
    if (view.kind === 'unsupported')
        return 'monitor';
    if (view.kind === 'unavailable' && view.reason === 'auth_failed')
        return 'lock';
    return 'plug';
};
exports.unavailableIcon = unavailableIcon;
const pad = (value) => String(value).padStart(2, '0');
/** HH:MM:SS. Anything that is not a sane number reads as zero. */
const formatDuration = (ms) => {
    const valid = typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : 0;
    const total = Math.floor(valid / MS_PER_SECOND);
    const hours = Math.floor(total / SECONDS_PER_HOUR);
    const minutes = Math.floor((total % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
    return `${pad(hours)}:${pad(minutes)}:${pad(total % SECONDS_PER_MINUTE)}`;
};
exports.formatDuration = formatDuration;
/**
 * The reported running time, moved on by the time since the PC reported it. Null when the
 * output is off or the PC gave no time. A paused output keeps its reported time, and a clock
 * that went backwards never takes it below that.
 */
const runningMs = (input) => {
    const { reportedMs, receivedAt, now, active, paused } = input;
    if (!active || reportedMs === null || !Number.isFinite(reportedMs) || reportedMs < 0)
        return null;
    if (paused)
        return reportedMs;
    return reportedMs + Math.max(0, now - receivedAt);
};
exports.runningMs = runningMs;
/** The microphone input and whether it is muted, or null when there is none to control. */
const micOf = (state) => {
    if (!state.micInput)
        return null;
    const input = state.inputs.find((entry) => entry.name === state.micInput);
    return input ? { name: input.name, muted: input.muted } : null;
};
exports.micOf = micOf;
/**
 * Polling waits for the PC's first answer: an older PC rejects the message and counts it
 * against the phone, so it must only ever be asked once.
 */
const shouldPollObs = (input) => input.connected && input.appActive && input.answered;
exports.shouldPollObs = shouldPollObs;
const deriveObsView = (state, waitedOut) => {
    if (!state)
        return waitedOut ? { kind: 'unsupported' } : { kind: 'loading' };
    if (!state.available)
        return { kind: 'unavailable', reason: state.reason ?? 'not_running' };
    return { kind: 'live', state };
};
exports.deriveObsView = deriveObsView;
/** The sheet's button must never do the opposite of what it says. */
const shouldCloseConfirm = (openedWhileStreaming, state, connected) => !connected || !state || !state.available || state.streaming !== openedWhileStreaming;
exports.shouldCloseConfirm = shouldCloseConfirm;
exports.INITIAL_OBS_UI = { pending: {}, notice: null };
exports.REPLAY_SAVED_TEXT = 'Replay saved';
const isPendingAt = (entry, now) => entry !== undefined && now - entry.at < exports.OBS_PENDING_TIMEOUT_MS;
/** False while the same action is still waiting for the PC. */
const canTap = (ui, action, now) => !isPendingAt(ui.pending[action], now);
exports.canTap = canTap;
const isPending = (ui, action, now) => isPendingAt(ui.pending[action], now);
exports.isPending = isPending;
const obsUiReducer = (ui, event) => {
    switch (event.type) {
        case 'tap':
            if (!(0, exports.canTap)(ui, event.action, event.now))
                return ui;
            return {
                ...ui,
                pending: { ...ui.pending, [event.action]: { target: event.target, at: event.now } }
            };
        case 'result': {
            const { [event.action]: _done, ...pending } = ui.pending;
            const notice = event.action === 'replay.save'
                ? { text: exports.REPLAY_SAVED_TEXT, kind: 'info', until: event.now + exports.OBS_NOTICE_MS }
                : ui.notice;
            return { pending, notice };
        }
        case 'error':
            return {
                pending: {},
                notice: { text: event.message, kind: 'error', until: event.now + exports.OBS_NOTICE_MS }
            };
        case 'disconnect':
            return exports.INITIAL_OBS_UI;
        case 'tick': {
            const noticeExpired = ui.notice !== null && event.now >= ui.notice.until;
            const entries = Object.entries(ui.pending);
            const live = entries.filter(([, entry]) => isPendingAt(entry, event.now));
            if (!noticeExpired && live.length === entries.length)
                return ui;
            return {
                pending: Object.fromEntries(live.map(([key]) => [key, ui.pending[key]])),
                notice: noticeExpired ? null : ui.notice
            };
        }
    }
};
exports.obsUiReducer = obsUiReducer;
/** After a request OBS never confirmed, the screen can't know what happened: look again. */
const shouldRefreshAfterError = (code) => code === 'obs_unconfirmed';
exports.shouldRefreshAfterError = shouldRefreshAfterError;
exports.INITIAL_OBS_ASKS = {
    unanswered: 0,
    retries: 0,
    firstUnansweredAt: null
};
const decideObsAsk = (tracker, kind, now) => {
    const allowed = kind === 'auto' ? tracker.unanswered === 0 : tracker.retries < exports.OBS_MAX_RETRIES_PER_CONNECTION;
    if (!allowed)
        return { send: false, tracker };
    return {
        send: true,
        tracker: {
            unanswered: tracker.unanswered + 1,
            retries: tracker.retries + (kind === 'retry' ? 1 : 0),
            firstUnansweredAt: tracker.firstUnansweredAt ?? now
        }
    };
};
exports.decideObsAsk = decideObsAsk;
/** Any obs.state answer, or a disconnect, starts the count again. */
const resetObsAsks = () => exports.INITIAL_OBS_ASKS;
exports.resetObsAsks = resetObsAsks;
/** An ask has waited the full first-answer time with no reply: the PC is too old for OBS. */
const hasWaitedOutObsAsk = (tracker, now) => tracker.firstUnansweredAt !== null && now - tracker.firstUnansweredAt >= exports.OBS_FIRST_ANSWER_WAIT_MS;
exports.hasWaitedOutObsAsk = hasWaitedOutObsAsk;
