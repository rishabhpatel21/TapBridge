"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.formatPairedAt = exports.formatRelativeTime = void 0;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const plural = (count, unit) => `${count} ${unit}${count === 1 ? '' : 's'} ago`;
// "just now", "2 minutes ago", "3 hours ago", "4 days ago".
const formatRelativeTime = (timestamp, now = Date.now()) => {
    if (!timestamp || timestamp > now)
        return 'a while ago';
    const elapsed = now - timestamp;
    if (elapsed < MINUTE_MS)
        return 'just now';
    if (elapsed < HOUR_MS)
        return plural(Math.floor(elapsed / MINUTE_MS), 'minute');
    if (elapsed < DAY_MS)
        return plural(Math.floor(elapsed / HOUR_MS), 'hour');
    return plural(Math.floor(elapsed / DAY_MS), 'day');
};
exports.formatRelativeTime = formatRelativeTime;
const formatPairedAt = (ts) => {
    if (!ts)
        return 'Never connected';
    const date = new Date(ts);
    return Number.isNaN(date.getTime()) ? 'Paired' : date.toLocaleString();
};
exports.formatPairedAt = formatPairedAt;
