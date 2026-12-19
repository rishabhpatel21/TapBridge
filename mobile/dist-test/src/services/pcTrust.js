"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.describePcTrust = void 0;
/**
 * One plain-language line for a paired PC's connection safety. The address, pin and certificate
 * fingerprint stay behind the optional Security details sheet.
 */
const describePcTrust = (pc) => {
    if (!pc.useTls)
        return { label: 'Not encrypted (dev)', tone: 'warning' };
    if (!pc.spkiPin)
        return { label: 'Re-pair needed', tone: 'danger' };
    return { label: 'Secure', tone: 'success' };
};
exports.describePcTrust = describePcTrust;
