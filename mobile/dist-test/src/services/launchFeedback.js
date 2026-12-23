"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createLaunchTracker = exports.makeRequestId = exports.launchFeedbackFor = exports.MAX_WAITING_LAUNCHES = exports.MAX_REQUEST_ID_LENGTH = void 0;
/** Longest request id the PC accepts. */
exports.MAX_REQUEST_ID_LENGTH = 64;
/** Launches that may wait for an answer at once; the oldest is forgotten past this. */
exports.MAX_WAITING_LAUNCHES = 32;
/**
 * What a tile shows for the PC's answer to a launch. 'unknown' and an answer with nothing
 * waiting show nothing.
 */
const launchFeedbackFor = (pendingId, outcome) => {
    if (!pendingId)
        return null;
    if (outcome === 'accepted' || outcome === 'failed')
        return { id: pendingId, result: outcome };
    return null;
};
exports.launchFeedbackFor = launchFeedbackFor;
/** Plain characters only, well inside the PC's length limit. */
const makeRequestId = (counter, now) => `l${now.toString(36)}-${counter.toString(36)}`.slice(0, exports.MAX_REQUEST_ID_LENGTH);
exports.makeRequestId = makeRequestId;
const createLaunchTracker = (now = Date.now) => {
    const waiting = new Map();
    let counter = 0;
    return {
        begin: (tileId) => {
            counter += 1;
            const requestId = (0, exports.makeRequestId)(counter, now());
            waiting.set(requestId, tileId);
            while (waiting.size > exports.MAX_WAITING_LAUNCHES) {
                const oldest = waiting.keys().next().value;
                if (oldest === undefined)
                    break;
                waiting.delete(oldest);
            }
            return requestId;
        },
        take: (requestId) => {
            if (requestId !== undefined) {
                const tileId = waiting.get(requestId) ?? null;
                waiting.delete(requestId);
                return tileId;
            }
            const newest = Array.from(waiting.keys()).pop();
            if (newest === undefined)
                return null;
            const tileId = waiting.get(newest) ?? null;
            waiting.delete(newest);
            return tileId;
        },
        clear: () => waiting.clear()
    };
};
exports.createLaunchTracker = createLaunchTracker;
