"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createKeepAwakeHolders = void 0;
const createKeepAwakeHolders = () => {
    let count = 0;
    return {
        acquire: () => {
            count += 1;
        },
        release: () => {
            count = Math.max(0, count - 1);
            return count === 0;
        },
        isIdle: () => count === 0
    };
};
exports.createKeepAwakeHolders = createKeepAwakeHolders;
