"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getNativeTlsWsModule = exports.isExpoGoRuntime = void 0;
const getExpoRuntime = () => {
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        return require('expo');
    }
    catch {
        return null;
    }
};
const isExpoGoRuntime = () => {
    try {
        const expo = getExpoRuntime();
        return Boolean(expo?.isRunningInExpoGo?.());
    }
    catch {
        return false;
    }
};
exports.isExpoGoRuntime = isExpoGoRuntime;
const getNativeTlsWsModule = () => {
    if ((0, exports.isExpoGoRuntime)()) {
        return null;
    }
    try {
        const expo = getExpoRuntime();
        return (expo?.requireOptionalNativeModule?.('TapBridgeTlsWs') ?? null);
    }
    catch {
        return null;
    }
};
exports.getNativeTlsWsModule = getNativeTlsWsModule;
