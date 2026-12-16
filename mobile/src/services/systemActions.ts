// Mirrors pc-client/src/systemActions.ts. The phone only ever sends one of these names.
export const SYSTEM_ACTIONS = [
  'media.play_pause',
  'media.next',
  'media.previous',
  'volume.up',
  'volume.down',
  'volume.mute',
  'system.lock',
  'system.sleep'
] as const;

export type SystemAction = (typeof SYSTEM_ACTIONS)[number];

export const SYSTEM_ACTION_LABELS: Record<SystemAction, string> = {
  'media.play_pause': 'Play / Pause',
  'media.next': 'Next track',
  'media.previous': 'Previous track',
  'volume.up': 'Volume up',
  'volume.down': 'Volume down',
  'volume.mute': 'Mute',
  'system.lock': 'Lock PC',
  'system.sleep': 'Sleep PC'
};

/** Power actions get an extra confirmation on the phone before they are sent. */
export const isPowerAction = (action: SystemAction): boolean => action.startsWith('system.');

export const isSystemAction = (value: unknown): value is SystemAction =>
  typeof value === 'string' && (SYSTEM_ACTIONS as readonly string[]).includes(value);

/** Keeps only known actions from a server list, in the phone's display order. */
export const parseEnabledActions = (value: unknown): SystemAction[] => {
  if (!Array.isArray(value)) return [];
  return SYSTEM_ACTIONS.filter((action) => value.includes(action));
};

export type PowerConfirmCopy = { title: string; body: string; confirmLabel: string };

/** Wording of the confirmation shown before a power action is sent. */
export const powerConfirmCopy = (
  action: 'system.lock' | 'system.sleep',
  pcName: string
): PowerConfirmCopy => {
  const name = pcName.trim() || 'This PC';
  if (action === 'system.lock') {
    return {
      title: 'Lock this PC?',
      body: `${name} will lock right away. You unlock it at the PC with your usual sign-in.`,
      confirmLabel: 'Lock PC'
    };
  }
  return {
    title: 'Sleep this PC?',
    body: `${name} will go to sleep right away. You wake it at the PC.`,
    confirmLabel: 'Sleep PC'
  };
};
