import assert from 'node:assert/strict';
import test from 'node:test';
import { readLocalNetwork } from '../src/services/localNetwork';

const fakeNetwork = (type: string, ip: string) => ({
  getNetworkStateAsync: async () => ({ type }),
  getIpAddressAsync: async () => ip
});

test('Wi-Fi and Ethernet give the start of the local address', async () => {
  for (const type of ['WIFI', 'ETHERNET']) {
    assert.deepEqual(await readLocalNetwork(fakeNetwork(type, '192.168.1.34')), {
      prefix: '192.168.1.',
      onMobileData: false
    });
  }
});

test('mobile data is reported and never offers a prefix, even for a private address', async () => {
  assert.deepEqual(await readLocalNetwork(fakeNetwork('CELLULAR', '10.4.5.6')), {
    prefix: null,
    onMobileData: true
  });
});

test('a VPN, a missing address, a missing module or an error falls back to the full address', async () => {
  const unknown = { prefix: null, onMobileData: false };
  assert.deepEqual(await readLocalNetwork(fakeNetwork('VPN', '10.8.0.2')), unknown);
  assert.deepEqual(await readLocalNetwork(fakeNetwork('WIFI', '0.0.0.0')), unknown);
  assert.deepEqual(await readLocalNetwork(null), unknown);
  assert.deepEqual(
    await readLocalNetwork({
      getNetworkStateAsync: async () => {
        throw new Error('unavailable');
      },
      getIpAddressAsync: async () => '192.168.1.34'
    }),
    unknown
  );
});
