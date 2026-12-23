import { useEffect, useMemo, useRef } from 'react';
import { useConnectionContext } from '../state/ConnectionContext';
import {
  BADGE_POLL_INTERVAL_MS,
  hasBadge,
  badgeInfo,
  isObsControlOn,
  shouldAskBadge,
  shouldAskOnResume,
  shouldPollBadge
} from '../services/obsBadge';
import type { ObsState } from '../services/obsState';
import { useAppActive } from './useAppActive';

type Options = {
  /** The badge is on screen: Home, or Controls on the Media tab. Another screen on top makes it false. */
  homeVisible: boolean;
  /** The OBS panel is open. It polls on its own, so the badge leaves refreshing to it. */
  panelPolling: boolean;
};

export type ObsBadgeData = {
  /** The PC's OBS state, or null while disconnected. */
  obs: ObsState | null;
  /** When that answer arrived. The badge moves the time on from here. */
  receivedAt: number;
  visible: boolean;
};

/**
 * What the LIVE / REC badge needs. Home asks the PC once per connection (through the same ask
 * tracker the OBS panel uses), then refreshes every 10 seconds while that is useful, and at once
 * when it starts again after a long pause. The one-second clock is not here: it lives in the
 * badge itself, so the screen only redraws when the badge appears, goes or gets a new answer.
 */
export const useObsBadge = ({ homeVisible, panelPolling }: Options): ObsBadgeData => {
  const { controls, status, requestObsState } = useConnectionContext();
  const connected = status === 'connected';
  const appActive = useAppActive();
  const requestRef = useRef(requestObsState);
  requestRef.current = requestObsState;

  const answered = controls.obs !== null;
  const controlOn = isObsControlOn(controls.obs);
  const asked = useRef(false);

  // One ask per connection. A new connection resets it. The OBS panel asks for itself.
  useEffect(() => {
    if (!connected) {
      asked.current = false;
      return;
    }
    const visible = homeVisible && !panelPolling;
    if (
      shouldAskBadge({
        connected,
        appActive,
        homeVisible: visible,
        askedThisConnection: asked.current
      })
    ) {
      asked.current = true;
      requestRef.current();
    }
  }, [connected, appActive, homeVisible, panelPolling]);

  /** When the PC's current answer arrived, so the time can move on between answers. */
  const receivedAt = useMemo(() => Date.now(), [controls.obs]);
  const receivedAtRef = useRef(receivedAt);
  receivedAtRef.current = receivedAt;

  const polling = shouldPollBadge({
    connected,
    appActive,
    homeVisible,
    answered,
    controlOn,
    panelPolling
  });
  useEffect(() => {
    if (!polling) return undefined;
    // Back from the background or another screen with an old answer: ask now, not in 10 seconds.
    if (
      shouldAskOnResume({
        polling,
        answered,
        lastAnswerAt: receivedAtRef.current,
        now: Date.now()
      })
    ) {
      requestRef.current({ poll: true });
    }
    const timer = setInterval(() => requestRef.current({ poll: true }), BADGE_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
    // `answered` is read once at the moment polling starts; a new answer must not re-ask.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [polling]);

  // After a disconnect the state is dropped by the connection, and nothing shows meanwhile.
  const obs = connected ? controls.obs : null;
  const visible = hasBadge(badgeInfo(obs, { receivedAt, now: receivedAt }));
  return { obs, receivedAt, visible };
};
