"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const localNetwork_1 = require("../src/services/localNetwork");
const fakeNetwork = (type, ip) => ({
    getNetworkStateAsync: async () => ({ type }),
    getIpAddressAsync: async () => ip
});
(0, node_test_1.default)('Wi-Fi and Ethernet give the start of the local address', async () => {
    for (const type of ['WIFI', 'ETHERNET']) {
        strict_1.default.deepEqual(await (0, localNetwork_1.readLocalNetwork)(fakeNetwork(type, '192.168.1.34')), {
            prefix: '192.168.1.',
            onMobileData: false
        });
    }
});
(0, node_test_1.default)('mobile data is reported and never offers a prefix, even for a private address', async () => {
    strict_1.default.deepEqual(await (0, localNetwork_1.readLocalNetwork)(fakeNetwork('CELLULAR', '10.4.5.6')), {
        prefix: null,
        onMobileData: true
    });
});
(0, node_test_1.default)('a VPN, a missing address, a missing module or an error falls back to the full address', async () => {
    const unknown = { prefix: null, onMobileData: false };
    strict_1.default.deepEqual(await (0, localNetwork_1.readLocalNetwork)(fakeNetwork('VPN', '10.8.0.2')), unknown);
    strict_1.default.deepEqual(await (0, localNetwork_1.readLocalNetwork)(fakeNetwork('WIFI', '0.0.0.0')), unknown);
    strict_1.default.deepEqual(await (0, localNetwork_1.readLocalNetwork)(null), unknown);
    strict_1.default.deepEqual(await (0, localNetwork_1.readLocalNetwork)({
        getNetworkStateAsync: async () => {
            throw new Error('unavailable');
        },
        getIpAddressAsync: async () => '192.168.1.34'
    }), unknown);
});
