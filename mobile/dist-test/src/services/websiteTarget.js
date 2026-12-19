"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeWebsiteTarget = void 0;
const MAX_TARGET_LENGTH = 2048;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const HAS_AUTHORITY_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const HOST_WITH_PORT = /^[^/\s:@]+:\d{1,5}(?:[/?#]|$)/;
const fail = (error) => ({ ok: false, error });
/**
 * Turns what a person typed into a full http(s) address. "rishabhpatel.me" becomes
 * "https://rishabhpatel.me/". Other schemes (javascript:, file:, data:, mailto:) are refused,
 * and so are addresses with a user name or password. The PC still applies its own checks.
 */
const normalizeWebsiteTarget = (input) => {
    const typed = input.trim();
    if (!typed)
        return fail('Enter a website address.');
    if (typed.length > MAX_TARGET_LENGTH)
        return fail('That address is too long.');
    if (/\s/.test(typed))
        return fail('Website addresses cannot contain spaces.');
    let candidate = typed;
    if (HAS_AUTHORITY_SCHEME.test(typed)) {
        if (!/^https?:\/\//i.test(typed))
            return fail('Only http and https addresses work.');
    }
    else if (HAS_SCHEME.test(typed) && !HOST_WITH_PORT.test(typed)) {
        return fail('Only http and https addresses work.');
    }
    else {
        candidate = `https://${typed}`;
    }
    let parsed;
    try {
        parsed = new URL(candidate);
    }
    catch {
        return fail('That does not look like a website address.');
    }
    if (parsed.username || parsed.password)
        return fail('Remove the user name and password.');
    if (!parsed.hostname.includes('.') && !parsed.hostname.includes(':')) {
        return fail('Add a domain such as example.com.');
    }
    return { ok: true, url: parsed.href };
};
exports.normalizeWebsiteTarget = normalizeWebsiteTarget;
