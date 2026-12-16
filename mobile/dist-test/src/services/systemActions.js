"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.powerConfirmCopy = exports.parseEnabledActions = exports.isSystemAction = exports.isPowerAction = exports.SYSTEM_ACTION_LABELS = exports.SYSTEM_ACTIONS = void 0;
// Mirrors pc-client/src/systemActions.ts. The phone only ever sends one of these names.
exports.SYSTEM_ACTIONS = [
    'media.play_pause',
    'media.next',
    'media.previous',
    'volume.up',
    'volume.down',
    'volume.mute',
    'system.lock',
    'system.sleep'
];
exports.SYSTEM_ACTION_LABELS = {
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
const isPowerAction = (action) => action.startsWith('system.');
exports.isPowerAction = isPowerAction;
const isSystemAction = (value) => typeof value === 'string' && exports.SYSTEM_ACTIONS.includes(value);
exports.isSystemAction = isSystemAction;
/** Keeps only known actions from a server list, in the phone's display order. */
const parseEnabledActions = (value) => {
    if (!Array.isArray(value))
        return [];
    return exports.SYSTEM_ACTIONS.filter((action) => value.includes(action));
};
exports.parseEnabledActions = parseEnabledActions;
/** Wording of the confirmation shown before a power action is sent. */
const powerConfirmCopy = (action, pcName) => {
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
exports.powerConfirmCopy = powerConfirmCopy;
