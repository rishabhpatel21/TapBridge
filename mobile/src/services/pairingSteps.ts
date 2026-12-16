import type { PairingProgressStep } from '../types/pairing';

export const isTerminalFailure = (step: PairingProgressStep): boolean =>
  step === 'rejected' || step === 'expired' || step === 'cancelled' || step === 'failed';
