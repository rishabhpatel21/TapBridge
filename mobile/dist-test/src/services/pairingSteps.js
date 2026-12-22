"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PAIRING_HELP_NOTE = exports.PAIRING_HELP_STEPS = exports.isTerminalFailure = void 0;
const isTerminalFailure = (step) => step === 'rejected' || step === 'expired' || step === 'cancelled' || step === 'failed';
exports.isTerminalFailure = isTerminalFailure;
exports.PAIRING_HELP_STEPS = [
    'Open TapBridge on your PC and choose Pair New Device',
    'Scan the QR code with this phone',
    'Approve this phone on your PC. The codes must match.'
];
exports.PAIRING_HELP_NOTE = 'Everything stays on your Wi-Fi. No account, no cloud.';
