"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.probeServerPin = void 0;
const src_1 = require("../../modules/tapbridge-tls-ws/src");
const SPKI_PIN_FORMAT = /^[A-Za-z0-9+/]{43}=$/;
const GRACE_MS = 2000;
let probeCounter = 0;
const UNAVAILABLE = 'This build cannot read the PC security identity. Install the TapBridge development build.';
/** Reads the PC's SPKI pin through the native module. Fails closed when it is unavailable. */
const probeServerPin = (host, port, timeoutMs, module = (0, src_1.getNativeTlsWsModule)()) => new Promise((resolve) => {
    if (!module || typeof module.probeCertificate !== 'function') {
        resolve({ ok: false, message: UNAVAILABLE });
        return;
    }
    probeCounter += 1;
    const probeId = `probe-${Date.now()}-${probeCounter}`;
    let done = false;
    const finish = (result) => {
        if (done)
            return;
        done = true;
        clearTimeout(timer);
        subscription.remove();
        resolve(result);
    };
    const subscription = module.addListener('onCertificateProbe', (event) => {
        if (event.probeId !== probeId)
            return;
        if (event.spkiPin && SPKI_PIN_FORMAT.test(event.spkiPin)) {
            finish({ ok: true, spkiPin: event.spkiPin });
            return;
        }
        finish({ ok: false, message: event.message || 'Could not reach the PC securely.' });
    });
    const timer = setTimeout(() => finish({ ok: false, message: 'The PC did not answer. Check the address.' }), timeoutMs + GRACE_MS);
    try {
        module.probeCertificate(probeId, host, port, timeoutMs);
    }
    catch {
        finish({ ok: false, message: UNAVAILABLE });
    }
});
exports.probeServerPin = probeServerPin;
