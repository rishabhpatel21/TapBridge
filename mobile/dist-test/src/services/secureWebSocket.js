"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createSecureWebSocketClient = exports.mapSecureSocketErrorMessage = exports.formatWebSocketUrl = exports.getPinningRuntimeSupport = exports.setNativeTlsWsModuleForTest = exports.setSecureWebSocketFactoryForTest = void 0;
const src_1 = require("../../modules/tapbridge-tls-ws/src");
const qrParser_1 = require("./qrParser");
let testFactoryOverride = null;
let testNativeModuleOverride = null;
const setSecureWebSocketFactoryForTest = (factory) => {
    testFactoryOverride = factory;
};
exports.setSecureWebSocketFactoryForTest = setSecureWebSocketFactoryForTest;
const setNativeTlsWsModuleForTest = (mod) => {
    testNativeModuleOverride = mod;
};
exports.setNativeTlsWsModuleForTest = setNativeTlsWsModuleForTest;
const getPinningRuntimeSupport = () => {
    const inExpoGo = (0, src_1.isExpoGoRuntime)();
    if (inExpoGo) {
        return {
            supported: false,
            isExpoGo: true,
            reason: 'Expo Go does not support native TLS certificate pinning. Install the TapBridge Expo Development Build.'
        };
    }
    const mod = testNativeModuleOverride ?? (0, src_1.getNativeTlsWsModule)();
    if (!mod) {
        return {
            supported: false,
            isExpoGo: false,
            reason: 'Native TLS pinning module (TapBridgeTlsWs) is unavailable in this binary. Rebuild with expo prebuild / EAS.'
        };
    }
    return { supported: true, isExpoGo: false };
};
exports.getPinningRuntimeSupport = getPinningRuntimeSupport;
const formatWebSocketUrl = (scheme, host, port) => {
    const trimmed = host.trim();
    const formattedHost = trimmed.includes(':') && !(trimmed.startsWith('[') && trimmed.endsWith(']'))
        ? `[${trimmed}]`
        : trimmed;
    return `${scheme}://${formattedHost}:${port}`;
};
exports.formatWebSocketUrl = formatWebSocketUrl;
const mapSecureSocketErrorMessage = (error) => {
    switch (error.code) {
        case 'CERTIFICATE_PIN_MISMATCH':
            return 'PC security identity has changed. Connection blocked.';
        case 'CERTIFICATE_EXPIRED':
            return 'PC server TLS certificate has expired. Restart TapBridge Desktop to renew it, then re-pair if required.';
        case 'CERTIFICATE_INVALID':
            return 'PC server TLS certificate is invalid or malformed.';
        case 'HOSTNAME_MISMATCH':
            return 'PC server certificate SAN does not match this IP address. Ensure TapBridge Desktop restarted after network changes.';
        case 'TLS_UNSUPPORTED':
            return error.message;
        case 'CONNECTION_TIMEOUT':
            return 'Timed out establishing a secure TLS connection to the PC.';
        case 'NETWORK_UNAVAILABLE':
            return 'Cannot reach the PC on your local network. Check Wi-Fi and firewall rules.';
        case 'TLS_HANDSHAKE_FAILED':
        default:
            return error.message || 'Secure TLS handshake failed.';
    }
};
exports.mapSecureSocketErrorMessage = mapSecureSocketErrorMessage;
class FailClosedClient {
    err;
    errorCb = null;
    closeCb = null;
    constructor(err) {
        this.err = err;
    }
    connect() {
        queueMicrotask(() => {
            this.errorCb?.(this.err);
            this.closeCb?.(1008, this.err.message);
        });
    }
    send() {
        return false;
    }
    close() { }
    isConnected() {
        return false;
    }
    onOpen() { }
    onMessage() { }
    onError(cb) {
        this.errorCb = cb;
    }
    onClose(cb) {
        this.closeCb = cb;
    }
}
class NativePinnedWebSocketClient {
    nativeMod;
    options;
    static nextId = 1;
    connectionId = `tb_tls_${NativePinnedWebSocketClient.nextId++}_${Date.now()}`;
    openCb = null;
    messageCb = null;
    errorCb = null;
    closeCb = null;
    subs = [];
    errorCleanupTimer = null;
    connected = false;
    closed = false;
    constructor(nativeMod, options) {
        this.nativeMod = nativeMod;
        this.options = options;
    }
    connect() {
        if (this.closed)
            return;
        this.cleanupListeners();
        this.subs.push(this.nativeMod.addListener('onOpen', (ev) => {
            if (ev.connectionId !== this.connectionId || this.closed)
                return;
            this.connected = true;
            this.openCb?.();
        }), this.nativeMod.addListener('onMessage', (ev) => {
            if (ev.connectionId !== this.connectionId || this.closed || !this.connected)
                return;
            this.messageCb?.(ev.data);
        }), this.nativeMod.addListener('onError', (ev) => {
            if (ev.connectionId !== this.connectionId || this.closed)
                return;
            this.connected = false;
            const message = ev.message || 'TLS verification failed';
            this.errorCb?.({
                code: ev.code || 'TLS_HANDSHAKE_FAILED',
                message
            });
            if (!this.closed && !this.errorCleanupTimer) {
                this.errorCleanupTimer = setTimeout(() => {
                    this.errorCleanupTimer = null;
                    if (this.closed)
                        return;
                    this.closed = true;
                    this.cleanupListeners();
                    this.closeCb?.(1006, message);
                }, 50);
            }
        }), this.nativeMod.addListener('onClose', (ev) => {
            if (ev.connectionId !== this.connectionId || this.closed)
                return;
            this.connected = false;
            this.closed = true;
            this.cleanupListeners();
            this.closeCb?.(ev.code ?? 1006, ev.reason ?? '');
        }));
        this.nativeMod.connect(this.connectionId, this.options.url, this.options.expectedPin.trim(), this.options.timeoutMs ?? 12_000);
    }
    send(message) {
        if (!this.connected || this.closed)
            return false;
        return this.nativeMod.send(this.connectionId, message);
    }
    close(code = 1000, reason = 'client_close') {
        if (this.closed)
            return;
        this.closed = true;
        this.connected = false;
        this.cleanupListeners();
        try {
            this.nativeMod.close(this.connectionId, code, reason);
        }
        catch {
            // ignore close failures
        }
    }
    isConnected() {
        return this.connected && !this.closed;
    }
    onOpen(callback) {
        this.openCb = callback;
    }
    onMessage(callback) {
        this.messageCb = callback;
    }
    onError(callback) {
        this.errorCb = callback;
    }
    onClose(callback) {
        this.closeCb = callback;
    }
    cleanupListeners() {
        if (this.errorCleanupTimer) {
            clearTimeout(this.errorCleanupTimer);
            this.errorCleanupTimer = null;
        }
        for (const sub of this.subs) {
            try {
                sub.remove();
            }
            catch {
                // ignore
            }
        }
        this.subs = [];
    }
}
class DevInsecureWebSocketClient {
    url;
    ws = null;
    openCb = null;
    messageCb = null;
    errorCb = null;
    closeCb = null;
    connected = false;
    constructor(url) {
        this.url = url;
    }
    connect() {
        try {
            const ws = new WebSocket(this.url);
            this.ws = ws;
            ws.onopen = () => {
                this.connected = true;
                this.openCb?.();
            };
            ws.onmessage = (event) => {
                if (typeof event.data === 'string') {
                    this.messageCb?.(event.data);
                }
            };
            ws.onerror = () => {
                this.connected = false;
                this.errorCb?.({
                    code: 'NETWORK_UNAVAILABLE',
                    message: 'Could not connect to explicit ws-dev endpoint.'
                });
            };
            ws.onclose = (ev) => {
                this.connected = false;
                this.closeCb?.(ev?.code ?? 1006, ev?.reason ?? '');
            };
        }
        catch (err) {
            this.errorCb?.({
                code: 'NETWORK_UNAVAILABLE',
                message: err instanceof Error ? err.message : 'Unable to open dev WebSocket'
            });
        }
    }
    send(message) {
        if (!this.ws || !this.connected || this.ws.readyState !== WebSocket.OPEN)
            return false;
        try {
            this.ws.send(message);
            return true;
        }
        catch {
            return false;
        }
    }
    close(code = 1000, reason = 'client_close') {
        this.connected = false;
        const ws = this.ws;
        this.ws = null;
        if (!ws)
            return;
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        try {
            ws.close(code, reason);
        }
        catch {
            // ignore
        }
    }
    isConnected() {
        return this.connected;
    }
    onOpen(callback) {
        this.openCb = callback;
    }
    onMessage(callback) {
        this.messageCb = callback;
    }
    onError(callback) {
        this.errorCb = callback;
    }
    onClose(callback) {
        this.closeCb = callback;
    }
}
/**
 * Creates a TLS-pinned WebSocket client for wss:// URLs (failing closed if native pinning
 * is unavailable, such as in Expo Go) or an explicit dev-only ws:// client in __DEV__.
 */
const createSecureWebSocketClient = (options) => {
    if (testFactoryOverride) {
        return testFactoryOverride(options);
    }
    const normalizedUrl = options.url.trim();
    if (normalizedUrl.startsWith('ws://')) {
        if (!options.allowInsecureDevWs || !(0, qrParser_1.isInsecureDevWsAllowed)()) {
            return new FailClosedClient({
                code: 'TLS_UNSUPPORTED',
                message: 'Plaintext ws:// connections are disabled. Enable TLS (wss://) on your PC.'
            });
        }
        return new DevInsecureWebSocketClient(normalizedUrl);
    }
    if (!normalizedUrl.startsWith('wss://')) {
        return new FailClosedClient({
            code: 'TLS_UNSUPPORTED',
            message: 'Unsupported WebSocket scheme; expected wss://.'
        });
    }
    if (options.pinFormat && options.pinFormat !== 'spki-sha256') {
        return new FailClosedClient({
            code: 'CERTIFICATE_INVALID',
            message: `Unsupported pin format (${options.pinFormat}).`
        });
    }
    if (!(0, qrParser_1.isValidSpkiPin)(options.expectedPin)) {
        return new FailClosedClient({
            code: 'CERTIFICATE_INVALID',
            message: 'Missing or invalid SPKI SHA-256 pin for TLS connection.'
        });
    }
    const support = (0, exports.getPinningRuntimeSupport)();
    if (!support.supported) {
        return new FailClosedClient({
            code: 'TLS_UNSUPPORTED',
            message: support.reason ||
                'Native TLS certificate pinning module is required. Expo Go fallback is blocked.'
        });
    }
    const mod = testNativeModuleOverride ?? (0, src_1.getNativeTlsWsModule)();
    if (!mod) {
        return new FailClosedClient({
            code: 'TLS_UNSUPPORTED',
            message: 'Native TLS pinning module unavailable.'
        });
    }
    return new NativePinnedWebSocketClient(mod, options);
};
exports.createSecureWebSocketClient = createSecureWebSocketClient;
