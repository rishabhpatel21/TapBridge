import type { PairingProgressStep } from '../types/pairing';

export const isTerminalFailure = (step: PairingProgressStep): boolean =>
  step === 'rejected' || step === 'expired' || step === 'cancelled' || step === 'failed';

export const PAIRING_HELP_STEPS: readonly string[] = [
  'Open TapBridge on your PC and choose Pair New Device',
  'Scan the QR code with this phone',
  'Approve this phone on your PC. The codes must match.'
];

export const PAIRING_HELP_NOTE = 'Everything stays on your Wi-Fi. No account, no cloud.';

export type PairingStageState = 'working' | 'approved' | 'rejected';

/** What the pairing screen's rings and disc show: working, approved (completed) or ended badly. */
export const pairingStageState = (step: PairingProgressStep): PairingStageState =>
  step === 'completed' ? 'approved' : isTerminalFailure(step) ? 'rejected' : 'working';
