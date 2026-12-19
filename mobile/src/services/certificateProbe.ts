import { getNativeTlsWsModule } from '../../modules/tapbridge-tls-ws/src';
import type { NativeTapBridgeTlsWsModule } from '../../modules/tapbridge-tls-ws/src';

export type ProbeResult = { ok: true; spkiPin: string } | { ok: false; message: string };

export type ProbeFn = (host: string, port: number, timeoutMs: number) => Promise<ProbeResult>;

const SPKI_PIN_FORMAT = /^[A-Za-z0-9+/]{43}=$/;
const GRACE_MS = 2000;
let probeCounter = 0;

const UNAVAILABLE =
  'This build cannot read the PC security identity. Install the TapBridge development build.';

/** Reads the PC's SPKI pin through the native module. Fails closed when it is unavailable. */
export const probeServerPin = (
  host: string,
  port: number,
  timeoutMs: number,
  module: NativeTapBridgeTlsWsModule | null = getNativeTlsWsModule()
): Promise<ProbeResult> =>
  new Promise((resolve) => {
    if (!module || typeof module.probeCertificate !== 'function') {
      resolve({ ok: false, message: UNAVAILABLE });
      return;
    }
    probeCounter += 1;
    const probeId = `probe-${Date.now()}-${probeCounter}`;
    let done = false;
    const finish = (result: ProbeResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      subscription.remove();
      resolve(result);
    };
    const subscription = module.addListener('onCertificateProbe', (event) => {
      if (event.probeId !== probeId) return;
      if (event.spkiPin && SPKI_PIN_FORMAT.test(event.spkiPin)) {
        finish({ ok: true, spkiPin: event.spkiPin });
        return;
      }
      finish({ ok: false, message: event.message || 'Could not reach the PC securely.' });
    });
    const timer = setTimeout(
      () => finish({ ok: false, message: 'The PC did not answer. Check the address.' }),
      timeoutMs + GRACE_MS
    );
    try {
      module.probeCertificate(probeId, host, port, timeoutMs);
    } catch {
      finish({ ok: false, message: UNAVAILABLE });
    }
  });
