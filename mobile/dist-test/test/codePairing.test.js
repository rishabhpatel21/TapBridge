"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_test_1 = __importDefault(require("node:test"));
const codePairing_1 = require("../src/services/codePairing");
const certificateProbe_1 = require("../src/services/certificateProbe");
const cryptoHmac_1 = require("../src/services/cryptoHmac");
(0, node_test_1.default)('PBKDF2 matches Node for short and long inputs', () => {
    for (const [password, saltHex, iterations] of [
        ['K7M39QXP', '00112233445566778899aabbccddeeff', 1],
        ['K7M39QXP', '00112233445566778899aabbccddeeff', 25],
        ['p'.repeat(100), 'aa', 3]
    ]) {
        const salt = Buffer.from(saltHex, 'hex');
        const expected = node_crypto_1.default.pbkdf2Sync(password, salt, iterations, 32, 'sha256').toString('hex');
        strict_1.default.equal((0, cryptoHmac_1.bytesToHex)((0, cryptoHmac_1.pbkdf2Sha256Block)((0, cryptoHmac_1.utf8Bytes)(password), salt, iterations)), expected);
    }
});
(0, node_test_1.default)('the proof equals what the PC computes', () => {
    const input = {
        code: 'K7M39QXP',
        saltHex: '00112233445566778899aabbccddeeff',
        iterations: 50,
        spkiPin: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
        sessionId: 'session-1',
        deviceFingerprint: 'device-1'
    };
    const key = node_crypto_1.default.pbkdf2Sync(input.code, Buffer.from(input.saltHex, 'hex'), 50, 32, 'sha256');
    const expected = node_crypto_1.default
        .createHmac('sha256', key)
        .update(['tapbridge-code-v1', input.spkiPin, input.sessionId, input.deviceFingerprint].join('|'))
        .digest('hex');
    strict_1.default.equal((0, codePairing_1.computeCodeProof)(input), expected);
});
(0, node_test_1.default)('hostile or malformed proof parameters are refused', () => {
    const base = {
        code: 'K7M39QXP',
        saltHex: 'aabb',
        iterations: 10,
        spkiPin: 'p',
        sessionId: 's',
        deviceFingerprint: 'd'
    };
    strict_1.default.notEqual((0, codePairing_1.computeCodeProof)(base), null);
    strict_1.default.equal((0, codePairing_1.computeCodeProof)({ ...base, iterations: 1_000_000_000 }), null);
    strict_1.default.equal((0, codePairing_1.computeCodeProof)({ ...base, iterations: 0 }), null);
    strict_1.default.equal((0, codePairing_1.computeCodeProof)({ ...base, saltHex: 'xyz' }), null);
    strict_1.default.equal((0, codePairing_1.computeCodeProof)({ ...base, saltHex: '' }), null);
});
(0, node_test_1.default)('codes normalise and format while typing', () => {
    strict_1.default.equal((0, codePairing_1.normalizePairingCode)('k7m3 9qxp'), 'K7M39QXP');
    strict_1.default.equal((0, codePairing_1.normalizePairingCode)('K7M3-9QX'), null);
    strict_1.default.equal((0, codePairing_1.normalizePairingCode)('K7M3-9QX0'), null);
    strict_1.default.equal((0, codePairing_1.formatCodeInput)('k7m39'), 'K7M3-9');
    strict_1.default.equal((0, codePairing_1.formatCodeInput)('k7m3'), 'K7M3');
    strict_1.default.equal((0, codePairing_1.formatCodeInput)('K7M3-9QXP-extra'), 'K7M3-9QXP');
    strict_1.default.equal((0, codePairing_1.formatCodeInput)('0o1il'), '');
});
(0, node_test_1.default)('PC addresses accept an IPv4 address with an optional port', () => {
    strict_1.default.deepEqual((0, codePairing_1.parsePcAddress)('192.168.1.20'), { host: '192.168.1.20', port: 5050 });
    strict_1.default.deepEqual((0, codePairing_1.parsePcAddress)(' 10.0.0.5:6000 '), { host: '10.0.0.5', port: 6000 });
    for (const bad of ['', 'pc.local', '300.1.1.1', '1.2.3', '1.2.3.4:0', '1.2.3.4:70000']) {
        strict_1.default.equal((0, codePairing_1.parsePcAddress)(bad), null, bad);
    }
});
(0, node_test_1.default)('the start of the PC address comes from a private phone address only', () => {
    strict_1.default.equal((0, codePairing_1.privateSubnetPrefix)('192.168.1.34'), '192.168.1.');
    strict_1.default.equal((0, codePairing_1.privateSubnetPrefix)('10.20.30.40'), '10.20.30.');
    strict_1.default.equal((0, codePairing_1.privateSubnetPrefix)('172.31.0.9'), '172.31.0.');
    for (const other of [
        '0.0.0.0',
        '100.72.1.5',
        '172.32.0.9',
        '8.8.8.8',
        '169.254.3.3',
        'fe80::1'
    ]) {
        strict_1.default.equal((0, codePairing_1.privateSubnetPrefix)(other), null, other);
    }
});
(0, node_test_1.default)('the last number joins the prefix and rejects anything else', () => {
    strict_1.default.deepEqual((0, codePairing_1.pcAddressFromLastNumber)('192.168.1.', ' 20 '), {
        host: '192.168.1.20',
        port: 5050
    });
    for (const bad of ['', '256', '1.2', '20:6000', '-1', 'ab', '1234']) {
        strict_1.default.equal((0, codePairing_1.pcAddressFromLastNumber)('192.168.1.', bad), null, bad);
    }
});
const fakeProbeModule = (reply) => {
    let listener = null;
    let removed = false;
    const module = {
        probeCertificate: (probeId) => {
            queueMicrotask(() => listener?.(reply(probeId)));
        },
        addListener: (_name, fn) => {
            listener = fn;
            return {
                remove: () => {
                    removed = true;
                }
            };
        }
    };
    return { module: module, wasRemoved: () => removed };
};
(0, node_test_1.default)('the certificate probe returns a valid pin and rejects anything else', async () => {
    const pin = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
    const good = fakeProbeModule((probeId) => ({ probeId, spkiPin: pin }));
    strict_1.default.deepEqual(await (0, certificateProbe_1.probeServerPin)('10.0.0.2', 5050, 100, good.module), {
        ok: true,
        spkiPin: pin
    });
    strict_1.default.equal(good.wasRemoved(), true);
    const junk = fakeProbeModule((probeId) => ({ probeId, spkiPin: 'not-a-pin' }));
    strict_1.default.equal((await (0, certificateProbe_1.probeServerPin)('10.0.0.2', 5050, 100, junk.module)).ok, false);
    const failed = fakeProbeModule((probeId) => ({ probeId, message: 'refused' }));
    const result = await (0, certificateProbe_1.probeServerPin)('10.0.0.2', 5050, 100, failed.module);
    strict_1.default.deepEqual(result, { ok: false, message: 'refused' });
    const none = await (0, certificateProbe_1.probeServerPin)('10.0.0.2', 5050, 100, null);
    strict_1.default.equal(none.ok, false);
});
