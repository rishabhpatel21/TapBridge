"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isObsControlOn = exports.shouldAskOnResume = exports.shouldPollBadge = exports.shouldAskBadge = exports.badgeLabel = exports.OPEN_OBS_HINT = exports.describeSpan = exports.hasBadge = exports.badgeInfo = exports.NO_BADGE = exports.formatBadgeTime = exports.BADGE_TICK_MS = exports.BADGE_POLL_INTERVAL_MS = void 0;
const obsPanel_1 = require("./obsPanel");
/**
 * The LIVE / REC badge on the PC pill. No React in here, so it can be tested directly.
 * The badge is only a glance: it asks the PC rarely and moves the time on by itself in between.
 */
exports.BADGE_POLL_INTERVAL_MS = 10_000;
exports.BADGE_TICK_MS = 1_000;
const MS_PER_SECOND = 1_000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3_600;
const pad = (value) => String(value).padStart(2, '0');
/** H:MM:SS with no leading zero on the hours. Anything that is not a sane number reads as 0:00:00. */
const formatBadgeTime = (ms) => {
    const valid = typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : 0;
    const total = Math.floor(valid / MS_PER_SECOND);
    const hours = Math.floor(total / SECONDS_PER_HOUR);
    const minutes = Math.floor((total % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
    return `${hours}:${pad(minutes)}:${pad(total % SECONDS_PER_MINUTE)}`;
};
exports.formatBadgeTime = formatBadgeTime;
exports.NO_BADGE = { live: null, rec: null, liveMs: null, recMs: null };
const badgeInfo = (state, clock) => {
    if (!state || !state.available)
        return exports.NO_BADGE;
    const liveMs = (0, obsPanel_1.runningMs)({
        reportedMs: state.streamMs,
        receivedAt: clock.receivedAt,
        now: clock.now,
        active: state.streaming
    });
    const recMs = (0, obsPanel_1.runningMs)({
        reportedMs: state.recordMs,
        receivedAt: clock.receivedAt,
        now: clock.now,
        active: state.recording,
        paused: state.recordPaused
    });
    return {
        live: state.streaming ? (liveMs === null ? 'LIVE' : `LIVE ${(0, exports.formatBadgeTime)(liveMs)}`) : null,
        rec: state.recording ? (recMs === null ? 'REC' : `REC ${(0, exports.formatBadgeTime)(recMs)}`) : null,
        liveMs,
        recMs
    };
};
exports.badgeInfo = badgeInfo;
const hasBadge = (info) => info.live !== null || info.rec !== null;
exports.hasBadge = hasBadge;
const plural = (count, unit) => `${count} ${unit}${count === 1 ? '' : 's'}`;
/** A span read out loud: "1 hour 24 minutes", "12 minutes", "less than a minute". */
const describeSpan = (ms) => {
    if (ms === null || !Number.isFinite(ms) || ms < 0)
        return 'a moment';
    const totalMinutes = Math.floor(ms / MS_PER_SECOND / SECONDS_PER_MINUTE);
    const hours = Math.floor(totalMinutes / SECONDS_PER_MINUTE);
    const minutes = totalMinutes % SECONDS_PER_MINUTE;
    if (hours === 0 && minutes === 0)
        return 'less than a minute';
    return [hours > 0 ? plural(hours, 'hour') : null, minutes > 0 ? plural(minutes, 'minute') : null]
        .filter(Boolean)
        .join(' ');
};
exports.describeSpan = describeSpan;
exports.OPEN_OBS_HINT = 'Open OBS controls';
/** What a screen reader says for the badge. */
const badgeLabel = (info) => {
    const parts = [];
    if (info.live !== null) {
        parts.push(info.liveMs === null ? 'Live' : `Live for ${(0, exports.describeSpan)(info.liveMs)}`);
    }
    if (info.rec !== null) {
        parts.push(info.recMs === null ? 'Recording' : `Recording for ${(0, exports.describeSpan)(info.recMs)}`);
    }
    return `${parts.join(', ')}. ${exports.OPEN_OBS_HINT}`;
};
exports.badgeLabel = badgeLabel;
/** The one ask per connection. The ask tracker still decides whether it really goes out. */
const shouldAskBadge = (input) => input.connected && input.appActive && input.homeVisible && !input.askedThisConnection;
exports.shouldAskBadge = shouldAskBadge;
/**
 * Refreshing every 10 seconds only makes sense once the PC has answered (an older PC counts every
 * ask it cannot answer), OBS control is on, and nothing else is already polling.
 */
const shouldPollBadge = (input) => input.connected &&
    input.appActive &&
    input.homeVisible &&
    input.answered &&
    input.controlOn &&
    !input.panelPolling;
exports.shouldPollBadge = shouldPollBadge;
/**
 * Coming back (from the background, from another screen) the badge asks at once when its last
 * answer is older than one poll interval, so an ended stream does not stay "LIVE" for 10 more
 * seconds. Never before the PC has answered once: until then only the one tracked ask goes out.
 */
const shouldAskOnResume = (input) => input.polling &&
    input.answered &&
    input.lastAnswerAt !== null &&
    input.now - input.lastAnswerAt > exports.BADGE_POLL_INTERVAL_MS;
exports.shouldAskOnResume = shouldAskOnResume;
/** OBS control is on unless the PC says it is turned off. */
const isObsControlOn = (state) => state !== null && !(state.available === false && state.reason === 'disabled');
exports.isObsControlOn = isObsControlOn;
