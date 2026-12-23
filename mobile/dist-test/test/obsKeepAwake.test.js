"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const obsKeepAwake_1 = require("../src/services/obsKeepAwake");
(0, node_test_1.default)('the screen is released only when nobody holds it any more', () => {
    const holders = (0, obsKeepAwake_1.createKeepAwakeHolders)();
    holders.acquire();
    strict_1.default.equal(holders.release(), true);
    strict_1.default.equal(holders.isIdle(), true);
});
(0, node_test_1.default)('a late activation of an old hold does not release a newer one', () => {
    const holders = (0, obsKeepAwake_1.createKeepAwakeHolders)();
    holders.acquire(); // first on
    strict_1.default.equal(holders.release(), true); // first off while its activation is still on the way
    holders.acquire(); // second on
    // The first activation answers late: nothing may be released, the second is active.
    strict_1.default.equal(holders.isIdle(), false);
    strict_1.default.equal(holders.release(), true); // second off, now it really is idle
});
(0, node_test_1.default)('releasing while another hold is active does not release the screen', () => {
    const holders = (0, obsKeepAwake_1.createKeepAwakeHolders)();
    holders.acquire();
    holders.acquire();
    strict_1.default.equal(holders.release(), false);
    strict_1.default.equal(holders.release(), true);
});
(0, node_test_1.default)('releasing more than was acquired never goes below idle', () => {
    const holders = (0, obsKeepAwake_1.createKeepAwakeHolders)();
    strict_1.default.equal(holders.release(), true);
    holders.acquire();
    strict_1.default.equal(holders.isIdle(), false);
});
