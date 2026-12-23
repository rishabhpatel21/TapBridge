import { useEffect, useMemo, useRef, useState } from 'react';
import { useConnectionContext } from '../state/ConnectionContext';
import {
  BADGE_POLL_INTERVAL_MS,
  BADGE_TICK_MS,
  type BadgeInfo,
  badgeInfo,
  hasBadge,
  isObsControlOn,
  shouldAskBadge,
  shouldPollBadge
} from '../services/obsBadge';
import { useAppActive } from './useAppActive';

type Options = {
  /** The Home list is on screen. Controls, a pop-up or another screen on top make it false. */
  homeVisible: boolean;
};

/**
 * What the LIVE / REC badge shows. Home asks the PC once per connection (through the same ask
 * tracker the OBS panel uses), then refreshes every 10 seconds while that is useful. The time
 * moves on every second by itself. Everything stops when this unmounts.
 */
export const useObsBadge = ({ homeVisible }: Options): BadgeInfo & { visible: boolean } => {
  const { controls, status, requestObsState } = useConnectionContext();
  const connected = status === 'connected';
  const appActive = useAppActive();
  const [now, setNow] = useState(Date.now());
  const requestRef = useRef(requestObsState);
  requestRef.current = requestObsState;

  const answered = controls.obs !== null;
  const controlOn = isObsControlOn(controls.obs);
  const asked = useRef(false);

  // One ask per connection. A new connection resets it.
  useEffect(() => {
    if (!connected) {
      asked.current = false;
      return;
    }
    if (shouldAskBadge({ connected, appActive, homeVisible, askedThisConnection: asked.current })) {
      asked.current = true;
      requestRef.current();
    }
  }, [connected, appActive, homeVisible]);

  const polling = shouldPollBadge({
    connected,
    appActive,
    homeVisible,
    answered,
    controlOn,
    panelPolling: false
  });
  useEffect(() => {
    if (!polling) return undefined;
    const timer = setInterval(() => requestRef.current({ poll: true }), BADGE_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [polling]);

  /** When the PC's current answer arrived, so the time can move on between answers. */
  const receivedAt = useMemo(() => Date.now(), [controls.obs]);

  const running =
    connected && controls.obs !== null && (controls.obs.streaming || controls.obs.recording);
  useEffect(() => {
    if (!running || !appActive) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), BADGE_TICK_MS);
    return () => clearInterval(timer);
  }, [running, appActive]);

  // After a disconnect the state is dropped by the connection, and nothing shows meanwhile.
  const info = connected
    ? badgeInfo(controls.obs, { receivedAt, now: Math.max(now, receivedAt) })
    : badgeInfo(null, { receivedAt, now });
  return { ...info, visible: hasBadge(info) };
};
