"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.applyRefusals = exports.refusedTileIds = exports.addLaunchAnswer = exports.MAX_LAUNCH_ANSWERS = void 0;
exports.MAX_LAUNCH_ANSWERS = 64;
/** Adds an answer with the next `seq`, keeping the newest `MAX_LAUNCH_ANSWERS`. */
const addLaunchAnswer = (answers, requestId, outcome) => {
    const seq = (answers[answers.length - 1]?.seq ?? 0) + 1;
    return [...answers, { seq, requestId, outcome }].slice(-exports.MAX_LAUNCH_ANSWERS);
};
exports.addLaunchAnswer = addLaunchAnswer;
/**
 * Tiles the PC refused to open. `requestItems` maps the request id of each launch this scene sent
 * to its tile. Answers for other launches, and answers that say the launch worked, are ignored.
 */
const refusedTileIds = (answers, requestItems) => {
    const refused = new Set();
    for (const answer of answers) {
        if (answer.outcome !== 'failed')
            continue;
        const tileId = requestItems.get(answer.requestId);
        if (tileId !== undefined)
            refused.add(tileId);
    }
    return refused;
};
exports.refusedTileIds = refusedTileIds;
/** Moves the refused tiles from launched to failed. A tile already failed stays where it is. */
const applyRefusals = (result, refused) => {
    if (refused.size === 0)
        return result;
    return {
        launched: result.launched.filter((id) => !refused.has(id)),
        failed: [...result.failed, ...result.launched.filter((id) => refused.has(id))]
    };
};
exports.applyRefusals = applyRefusals;
