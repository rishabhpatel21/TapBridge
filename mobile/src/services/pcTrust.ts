import { SavedPcRecord } from '../types/pairing';

export type PcTrust = { label: string; tone: 'success' | 'warning' | 'danger' };

/**
 * One plain-language line for a paired PC's connection safety. The address, pin and certificate
 * fingerprint stay behind the optional Security details sheet.
 */
export const describePcTrust = (pc: Pick<SavedPcRecord, 'useTls' | 'spkiPin'>): PcTrust => {
  if (!pc.useTls) return { label: 'Not encrypted (dev)', tone: 'warning' };
  if (!pc.spkiPin) return { label: 'Re-pair needed', tone: 'danger' };
  return { label: 'Secure', tone: 'success' };
};
