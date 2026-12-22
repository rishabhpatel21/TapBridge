import { privateSubnetPrefix } from './codePairing';

/** What the phone knows about its own network when someone types a PC address by hand. */
export type LocalNetwork = {
  /** "192.168.1." when the phone has a private address on Wi-Fi or Ethernet, otherwise null. */
  prefix: string | null;
  /** True when the phone is on mobile data, where it cannot reach the PC. */
  onMobileData: boolean;
};

type NativeNetworkModule = {
  getNetworkStateAsync(): Promise<{ type?: string }>;
  getIpAddressAsync(): Promise<string>;
};

const UNKNOWN_NETWORK: LocalNetwork = { prefix: null, onMobileData: false };
const LOCAL_NETWORK_TYPES = ['WIFI', 'ETHERNET'];

/**
 * Looks the module up directly because importing expo-network throws in a build made before it
 * was added. Those builds fall back to typing the full address.
 */
const getNativeNetworkModule = (): NativeNetworkModule | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const expo = require('expo') as {
      requireOptionalNativeModule?: <T>(moduleName: string) => T | null;
    };
    return expo.requireOptionalNativeModule?.<NativeNetworkModule>('ExpoNetwork') ?? null;
  } catch {
    return null;
  }
};

export const readLocalNetwork = async (
  network: NativeNetworkModule | null = getNativeNetworkModule()
): Promise<LocalNetwork> => {
  if (!network) return UNKNOWN_NETWORK;
  try {
    const { type } = await network.getNetworkStateAsync();
    if (type === 'CELLULAR') return { prefix: null, onMobileData: true };
    if (!type || !LOCAL_NETWORK_TYPES.includes(type)) return UNKNOWN_NETWORK;
    return { prefix: privateSubnetPrefix(await network.getIpAddressAsync()), onMobileData: false };
  } catch {
    return UNKNOWN_NETWORK;
  }
};
