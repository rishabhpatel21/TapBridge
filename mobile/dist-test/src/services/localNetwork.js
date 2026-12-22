"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readLocalNetwork = void 0;
const codePairing_1 = require("./codePairing");
const UNKNOWN_NETWORK = { prefix: null, onMobileData: false };
const LOCAL_NETWORK_TYPES = ['WIFI', 'ETHERNET'];
/**
 * Looks the module up directly because importing expo-network throws in a build made before it
 * was added. Those builds fall back to typing the full address.
 */
const getNativeNetworkModule = () => {
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const expo = require('expo');
        return expo.requireOptionalNativeModule?.('ExpoNetwork') ?? null;
    }
    catch {
        return null;
    }
};
const readLocalNetwork = async (network = getNativeNetworkModule()) => {
    if (!network)
        return UNKNOWN_NETWORK;
    try {
        const { type } = await network.getNetworkStateAsync();
        if (type === 'CELLULAR')
            return { prefix: null, onMobileData: true };
        if (!type || !LOCAL_NETWORK_TYPES.includes(type))
            return UNKNOWN_NETWORK;
        return { prefix: (0, codePairing_1.privateSubnetPrefix)(await network.getIpAddressAsync()), onMobileData: false };
    }
    catch {
        return UNKNOWN_NETWORK;
    }
};
exports.readLocalNetwork = readLocalNetwork;
