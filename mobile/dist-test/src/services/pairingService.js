"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.startPairingWithPc = void 0;
const secureCredentialStore_1 = require("./secureCredentialStore");
const savedPcsStore_1 = require("./savedPcsStore");
const defaultCreateWebSocket = (url) => new WebSocket(url);
const normalizeFp = (fp) => fp.trim().toUpperCase();
const startPairingWithPc = (options, deps = {}) => {
    const createWebSocket = deps.createWebSocket ?? defaultCreateWebSocket;
    const credStore = deps.credStore ?? secureCredentialStore_1.secureCredentialStore;
    const pcStore = deps.pcStore ?? savedPcsStore_1.savedPcsStore;
    const now = deps.now ?? Date.now;
    let cancelled = false;
    let settled = false;
    let socket = null;
    let timeoutId = null;
    let resolveOuter;
    const notify = (step, message) => {
        options.onStep?.(step, message);
    };
    const cleanup = () => {
        if (timeoutId) {
            clearTimeout(timeoutId);
            timeoutId = null;
        }
        if (socket) {
            socket.onopen = null;
            socket.onmessage = null;
            socket.onerror = null;
            socket.onclose = null;
            try {
                socket.close(1000, 'pairing_finished');
            }
            catch {
                // ignore close errors
            }
            socket = null;
        }
    };
    const finish = (result) => {
        if (settled)
            return;
        settled = true;
        cleanup();
        resolveOuter(result);
    };
    const promise = new Promise((resolve) => {
        resolveOuter = resolve;
        if (now() >= options.qr.expiresAt) {
            notify('expired', 'Pairing code has expired. Generate a new QR code on your PC.');
            finish({
                ok: false,
                step: 'expired',
                message: 'Pairing code has expired. Generate a new QR code on your PC.'
            });
            return;
        }
        const scheme = options.qr.useTls ? 'wss' : 'ws';
        const url = `${scheme}://${options.qr.ip}:${options.qr.port}`;
        notify('connecting', `Connecting to ${options.qr.pcName} (${url})...`);
        try {
            socket = createWebSocket(url);
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : 'Unable to open WebSocket connection to PC.';
            notify('failed', msg);
            finish({ ok: false, step: 'failed', message: msg });
            return;
        }
        const remainingMs = Math.max(5_000, Math.min(options.qr.expiresAt - now() + 5_000, 180_000));
        timeoutId = setTimeout(() => {
            notify('expired', 'Pairing timed out before the PC owner approved.');
            finish({
                ok: false,
                step: 'expired',
                message: 'Pairing timed out before the PC owner approved.'
            });
        }, remainingMs);
        let handshakeVerified = false;
        let pairingRequestSent = false;
        socket.onopen = () => {
            if (cancelled || settled)
                return;
            notify('verifying_identity', 'Verifying PC certificate fingerprint...');
        };
        socket.onerror = () => {
            if (cancelled || settled)
                return;
            const tlsHint = options.qr.useTls
                ? 'Could not establish a secure TLS connection. If using a self-signed certificate on mobile, trust the TapBridge certificate on your device or enable Explicit Dev WS mode in PC Desktop Settings for local development.'
                : 'Could not connect to the PC endpoint. Check Wi-Fi and firewall settings.';
            notify('failed', tlsHint);
            finish({ ok: false, step: 'failed', message: tlsHint });
        };
        socket.onclose = (ev) => {
            if (cancelled || settled)
                return;
            const reason = ev?.reason ? `: ${ev.reason}` : '';
            const message = `Connection closed before pairing completed${reason}.`;
            notify('failed', message);
            finish({ ok: false, step: 'failed', message });
        };
        socket.onmessage = async (event) => {
            if (cancelled || settled || typeof event.data !== 'string')
                return;
            let msg;
            try {
                msg = JSON.parse(event.data);
            }
            catch {
                return;
            }
            if (msg.type === 'connection.status') {
                if (options.qr.useTls && msg.payload.transport !== 'wss') {
                    const message = 'Security error: PC refused encrypted TLS transport.';
                    notify('failed', message);
                    finish({ ok: false, step: 'failed', message });
                    return;
                }
                if (msg.payload.pcId !== options.qr.pcId ||
                    normalizeFp(msg.payload.certFingerprint) !== normalizeFp(options.qr.certFingerprint)) {
                    const message = 'Identity verification failed: PC certificate fingerprint does not match the QR code.';
                    notify('failed', message);
                    finish({ ok: false, step: 'failed', message });
                    return;
                }
                handshakeVerified = true;
                if (!pairingRequestSent) {
                    pairingRequestSent = true;
                    notify('requesting_approval', `Sending pairing request to ${options.qr.pcName}...`);
                    const deviceFingerprint = await credStore.getOrCreateDeviceFingerprint();
                    if (cancelled || settled || !socket)
                        return;
                    socket.send(JSON.stringify({
                        type: 'pairing.request',
                        payload: {
                            protocolVersion: 2,
                            sessionId: options.qr.sessionId,
                            challenge: options.qr.challenge,
                            deviceName: options.deviceName.trim() || 'Mobile Device',
                            devicePlatform: options.devicePlatform,
                            deviceFingerprint
                        }
                    }));
                }
                return;
            }
            if (msg.type === 'pairing.status') {
                if (msg.payload.sessionId !== options.qr.sessionId)
                    return;
                notify('waiting_approval', msg.payload.message ?? `Waiting for approval on ${options.qr.pcName}...`);
                return;
            }
            if (msg.type === 'pairing.complete') {
                if (!handshakeVerified) {
                    notify('failed', 'Protocol error: pairing completed without identity verification.');
                    finish({
                        ok: false,
                        step: 'failed',
                        message: 'Protocol error: pairing completed without identity verification.'
                    });
                    return;
                }
                if (msg.payload.sessionId !== options.qr.sessionId ||
                    msg.payload.pcId !== options.qr.pcId ||
                    normalizeFp(msg.payload.certFingerprint) !== normalizeFp(options.qr.certFingerprint)) {
                    notify('failed', 'Security error: pairing response failed PC identity verification.');
                    finish({
                        ok: false,
                        step: 'failed',
                        message: 'Security error: pairing response failed PC identity verification.'
                    });
                    return;
                }
                notify('approved', 'Approved by PC owner. Securing device credentials...');
                notify('saving_credentials', 'Saving credentials in OS SecureStore...');
                try {
                    await credStore.savePcCredential(msg.payload.pcId, {
                        credential: msg.payload.credential,
                        certFingerprint: normalizeFp(msg.payload.certFingerprint),
                        deviceId: msg.payload.deviceId
                    });
                    const record = {
                        pcId: msg.payload.pcId,
                        pcName: msg.payload.pcName || options.qr.pcName,
                        ip: options.qr.ip,
                        port: options.qr.port,
                        useTls: options.qr.useTls,
                        certFingerprint: normalizeFp(msg.payload.certFingerprint),
                        deviceId: msg.payload.deviceId,
                        pairedAt: now(),
                        lastConnectedAt: null,
                        credentialVersion: 1
                    };
                    await pcStore.savePcRecord(record);
                    await pcStore.setActivePcId(record.pcId);
                    notify('completed', `Paired securely with ${record.pcName}.`);
                    finish({ ok: true, pcRecord: record });
                }
                catch (err) {
                    const message = err instanceof Error
                        ? `Failed to store credential securely: ${err.message}`
                        : 'Failed to store credential securely on this device.';
                    notify('failed', message);
                    finish({ ok: false, step: 'failed', message });
                }
                return;
            }
            if (msg.type === 'pairing.rejected') {
                const message = msg.payload.message || 'Pairing request was rejected by the PC owner.';
                notify('rejected', message);
                finish({ ok: false, step: 'rejected', message });
                return;
            }
            if (msg.type === 'pairing.expired') {
                const message = msg.payload.message || 'Pairing session expired. Generate a new QR code.';
                notify('expired', message);
                finish({ ok: false, step: 'expired', message });
                return;
            }
            if (msg.type === 'pairing.cancelled') {
                const message = msg.payload.message || 'Pairing session was cancelled on the PC.';
                notify('cancelled', message);
                finish({ ok: false, step: 'cancelled', message });
                return;
            }
            if (msg.type === 'error') {
                const message = msg.payload.message || 'PC rejected the pairing request.';
                notify('failed', message);
                finish({ ok: false, step: 'failed', message });
            }
        };
    });
    return {
        promise,
        cancel: () => {
            if (settled)
                return;
            cancelled = true;
            notify('cancelled', 'Pairing cancelled.');
            finish({ ok: false, step: 'cancelled', message: 'Pairing cancelled.' });
        }
    };
};
exports.startPairingWithPc = startPairingWithPc;
