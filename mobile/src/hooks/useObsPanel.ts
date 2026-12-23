import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useConnectionContext } from '../state/ConnectionContext';
import { useAppActive } from './useAppActive';
import { type ObsAction, hasMixer } from '../services/obsState';
import {
  INITIAL_OBS_UI,
  OBS_FIRST_ANSWER_WAIT_MS,
  OBS_POLL_INTERVAL_MS,
  canTap,
  deriveObsView,
  obsUiReducer,
  shouldPollObs,
  shouldRefreshAfterError
} from '../services/obsPanel';

const TICK_MS = 1_000;

/**
 * Everything the OBS panel does besides drawing: asks the PC for the state when the panel opens,
 * after a reconnect and on returning to the app, then polls while the panel is on screen. The
 * panel is only mounted while it is visible, so unmounting stops all of it.
 */
export const useObsPanel = () => {
  const { controls, status, requestObsState, obsAsksWaitedOut, sendObsAction, sendObsVolume } =
    useConnectionContext();
  const connected = status === 'connected';
  const appActive = useAppActive();
  const [ui, dispatch] = useReducer(obsUiReducer, INITIAL_OBS_UI);
  const [now, setNow] = useState(Date.now());
  // An ask from an earlier visit may already have gone unanswered for good.
  const [waitedOut, setWaitedOut] = useState(() => obsAsksWaitedOut());
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const answered = controls.obs !== null;
  const answeredRef = useRef(answered);
  answeredRef.current = answered;
  const requestRef = useRef(requestObsState);
  requestRef.current = requestObsState;
  const sendRef = useRef(sendObsAction);
  sendRef.current = sendObsAction;
  const volumeRef = useRef(sendObsVolume);
  volumeRef.current = sendObsVolume;
  const mixerRef = useRef(false);
  mixerRef.current = controls.obs !== null && controls.obs.available && hasMixer(controls.obs);

  /** When the PC's current answer arrived, so a running time can move on between polls. */
  const receivedAt = useMemo(() => Date.now(), [controls.obs]);

  const waitedOutRef = useRef(obsAsksWaitedOut);
  waitedOutRef.current = obsAsksWaitedOut;

  const ask = useCallback((retry: boolean) => {
    const outcome = requestRef.current(retry ? { retry: true } : undefined);
    // Held back: the PC was asked enough times already. Send nothing more, but still show the
    // short busy state, and if the earlier ask has waited long enough say so straight away.
    const stale = outcome === 'held' && !retry && waitedOutRef.current();
    setWaitedOut(stale);
    setRetrying(retry);
    setAttempt((count) => count + 1);
  }, []);

  // Ask at once when the panel opens, after a reconnect and when the app comes back.
  useEffect(() => {
    if (connected && appActive) ask(false);
  }, [connected, appActive, ask]);

  // No usable answer in time: the PC's TapBridge probably can't do OBS yet.
  useEffect(() => {
    if (attempt === 0) return undefined;
    const timer = setTimeout(() => {
      setRetrying(false);
      if (!answeredRef.current) setWaitedOut(true);
    }, OBS_FIRST_ANSWER_WAIT_MS);
    return () => clearTimeout(timer);
  }, [attempt]);

  useEffect(() => setRetrying(false), [controls.obs]);

  const polling = shouldPollObs({ connected, appActive, answered });
  useEffect(() => {
    if (!polling) return undefined;
    const timer = setInterval(() => requestRef.current({ poll: true }), OBS_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [polling]);

  // Lets running times move on and lets pending actions and notices run out.
  useEffect(() => {
    if (!connected || !appActive) return undefined;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      dispatch({ type: 'tick', now: current });
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [connected, appActive]);

  useEffect(() => {
    if (!connected) dispatch({ type: 'disconnect' });
  }, [connected]);

  // Only react to news that arrived while the panel was open, not to an older answer.
  const seenAction = useRef(controls.obsLastAction);
  useEffect(() => {
    const last = controls.obsLastAction;
    if (!last || last === seenAction.current) return;
    seenAction.current = last;
    dispatch({ type: 'result', action: last.action, now: Date.now() });
  }, [controls.obsLastAction]);

  const seenError = useRef(controls.obsErrorInfo);
  useEffect(() => {
    const info = controls.obsErrorInfo;
    if (!info || info === seenError.current) return;
    seenError.current = info;
    dispatch({ type: 'error', message: info.message, now: Date.now() });
    if (shouldRefreshAfterError(info.code)) requestRef.current({ poll: true });
  }, [controls.obsErrorInfo]);

  const noticeText = ui.notice?.text ?? null;
  useEffect(() => {
    if (noticeText) AccessibilityInfo.announceForAccessibility(noticeText);
  }, [noticeText]);

  const act = useCallback(
    (action: ObsAction, target?: string) => {
      const current = Date.now();
      if (!canTap(ui, action, current)) return;
      dispatch({ type: 'tap', action, target, now: current });
      if (!sendRef.current(action, target)) {
        dispatch({ type: 'error', message: "Couldn't reach your PC. Try again.", now: current });
      }
    },
    [ui]
  );

  /**
   * Sets an input's level. Nothing is sent unless the PC reported volumes: an older PC drops a
   * phone after 5 messages it does not know. A failed send shows the usual error line.
   */
  const setVolume = useCallback((input: string, db: number): boolean => {
    if (!mixerRef.current) return false;
    if (volumeRef.current(input, db)) return true;
    dispatch({ type: 'error', message: "Couldn't reach your PC. Try again.", now: Date.now() });
    return false;
  }, []);

  return {
    setVolume,
    view: deriveObsView(controls.obs, waitedOut),
    ui,
    now,
    receivedAt,
    retrying,
    connected,
    act,
    tryAgain: () => ask(true)
  };
};
