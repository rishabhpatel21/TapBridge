"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildWebsiteIcon = exports.getWebsiteFaviconUri = exports.normalizeUrl = void 0;
const normalizeUrl = (value) => {
    const trimmed = value.trim();
    if (!trimmed)
        return null;
    try {
        return new URL(trimmed);
    }
    catch {
        // ignore
    }
    try {
        return new URL(`https://${trimmed}`);
    }
    catch {
        return null;
    }
};
exports.normalizeUrl = normalizeUrl;
const getWebsiteFaviconUri = (target) => {
    const url = (0, exports.normalizeUrl)(target);
    if (!url)
        return null;
    return `https://www.google.com/s2/favicons?domain_url=${encodeURIComponent(url.href)}&sz=128`;
};
exports.getWebsiteFaviconUri = getWebsiteFaviconUri;
const buildWebsiteIcon = (target) => {
    const favicon = (0, exports.getWebsiteFaviconUri)(target);
    if (!favicon)
        return null;
    return { type: 'image', uri: favicon, auto: true };
};
exports.buildWebsiteIcon = buildWebsiteIcon;
