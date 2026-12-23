/** The hand-made Lottie files in assets/lottie, by name. Metro needs literal require paths. */
const SOURCES = {
  'approval-check': require('../../assets/lottie/approval-check.json'),
  'launch-success': require('../../assets/lottie/launch-success.json'),
  'launch-failure': require('../../assets/lottie/launch-failure.json'),
  'empty-no-pc': require('../../assets/lottie/empty-no-pc.json'),
  'empty-offline': require('../../assets/lottie/empty-offline.json'),
  'empty-obs': require('../../assets/lottie/empty-obs.json'),
  'splash-logo': require('../../assets/lottie/splash-logo.json')
} as const;

export type LottieName = keyof typeof SOURCES;

export const lottieSource = (name: LottieName) => SOURCES[name];
