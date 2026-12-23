import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useConnectionContext } from '../state/ConnectionContext';
import { useAppActive } from './useAppActive';
import type { RunningApp, RunningAppAction, Screen } from '../types/ws';
import {
  RUNNING_POLL_MS,
  markStillOpen,
  orderRunningApps,
  pruneStillOpen,
  resultNotice,
  runningActionMessage,
  runningListMessage,
  runningMoveMessage,
  shouldPollRunning,
  UNREACHABLE_NOTICE
} from '../services/runningApps';

const NO_SCREENS: Screen[] = [];
const NOTICE_MS = 6_000;
/** Longest wait for the PC's answer before a row stops showing it is busy. */
const BUSY_MS = 10_000;

/**
 * Everything the running apps pop-up does besides drawing. It asks the PC for the list at once and
 * then every 4 seconds, but only while the pop-up is open, the phone is connected and this app is
 * in the foreground, and asks again right after each answer to an action. It sends the new
 * messages only when the PC said it can manage apps, because an older PC app drops a phone that
 * sends it messages it does not know.
 */
export const useRunningApps = (open: boolean) => {
  const { controls, status, send } = useConnectionContext();
  const connected = status === 'connected';
  const appActive = useAppActive();
  const manage = controls.runningManage;
  const manageRef = useRef(manage);
  manageRef.current = manage;
  const sendRef = useRef(send);
  sendRef.current = send;

  const screensRef = useRef<Screen[]>(controls.runningScreens ?? NO_SCREENS);
  screensRef.current = controls.runningScreens ?? NO_SCREENS;

  const [stillOpen, setStillOpen] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const orderRef = useRef<string[]>([]);

  const ask = useCallback(() => {
    const message = runningListMessage(manageRef.current);
    if (message) sendRef.current(message);
  }, []);

  // The list needs `manage`, which the PC sends with its running apps. Learn it when opening.
  useEffect(() => {
    if (open && connected && appActive) sendRef.current({ type: 'list_running' });
  }, [open, connected, appActive]);

  const polling = shouldPollRunning({ open, connected, appActive, manage });
  useEffect(() => {
    if (!polling) return undefined;
    ask();
    const timer = setInterval(ask, RUNNING_POLL_MS);
    return () => clearInterval(timer);
  }, [polling, ask]);

  // Only react to answers that arrive while the pop-up is open, not to an older one.
  const seenResult = useRef(controls.runningResult);
  useEffect(() => {
    const result = controls.runningResult;
    if (!result || result === seenResult.current) return;
    seenResult.current = result;
    setBusyId(null);
    if (result.code === 'still_open') setStillOpen((marks) => markStillOpen(marks, result.id));
    setNotice(resultNotice(result));
    if (open) ask();
  }, [controls.runningResult, open, ask]);

  useEffect(() => {
    if (controls.runningApps) {
      setStillOpen((marks) => pruneStillOpen(marks, controls.runningApps ?? []));
    }
  }, [controls.runningApps]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!busyId) return undefined;
    const timer = setTimeout(() => setBusyId(null), BUSY_MS);
    return () => clearTimeout(timer);
  }, [busyId]);

  useEffect(() => {
    if (open) return;
    setNotice(null);
    setBusyId(null);
    setStillOpen([]);
    orderRef.current = [];
  }, [open]);

  const ordered = useMemo<RunningApp[] | null>(() => {
    if (!controls.runningApps) return null;
    const next = orderRunningApps(controls.runningApps, orderRef.current);
    orderRef.current = next.order;
    return next.apps;
  }, [controls.runningApps]);

  const act = useCallback((action: RunningAppAction, id: string): boolean => {
    const message = runningActionMessage(manageRef.current, action, id);
    if (!message) return false;
    setNotice(null);
    setBusyId(id);
    if (sendRef.current(message)) return true;
    // Nothing was sent, so no answer is coming: do not leave the row waiting for one.
    setBusyId(null);
    setNotice(UNREACHABLE_NOTICE);
    return false;
  }, []);

  const move = useCallback((id: string, screenId: string): boolean => {
    const message = runningMoveMessage(manageRef.current, screensRef.current, id, screenId);
    if (!message) return false;
    setNotice(null);
    setBusyId(id);
    if (sendRef.current(message)) return true;
    setBusyId(null);
    setNotice(UNREACHABLE_NOTICE);
    return false;
  }, []);

  return {
    connected,
    manage,
    /** The PC's screens. Empty until it has listed them, and on a PC that cannot. */
    screens: controls.runningScreens ?? NO_SCREENS,
    /** The apps open on the PC, or null until it has answered. */
    apps: ordered,
    stillOpen,
    notice,
    busyId,
    error: controls.runningError,
    act,
    move
  };
};
