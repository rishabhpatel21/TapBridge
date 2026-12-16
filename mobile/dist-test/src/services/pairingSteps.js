"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isTerminalFailure = void 0;
const isTerminalFailure = (step) => step === 'rejected' || step === 'expired' || step === 'cancelled' || step === 'failed';
exports.isTerminalFailure = isTerminalFailure;
