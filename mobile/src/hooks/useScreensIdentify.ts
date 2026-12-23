import { useCallback, useEffect, useRef, useState } from 'react';
import { useConnectionContext } from '../state/ConnectionContext';
import {
  IDENTIFY_FAILED_NOTICE,
  IDENTIFY_WAIT_MS,
  identifyNotice,
  screensIdentifyMessage
} from '../services/screens';

/**
 * The Identify button of the screens sheet. It sends the request only to a PC that said it can
 * list screens, waits for the answer for at most 5 seconds, and keeps a failed answer's message.
 * It forgets everything when the sheet closes.
 */
export const useScreensIdentify = (open: boolean) => {
  const { controls, send } = useConnectionContext();
  const manageRef = useRef(controls.runningManage);
  manageRef.current = controls.runningManage;
  const sendRef = useRef(send);
  sendRef.current = send;

  const [waiting, setWaiting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Only react to answers that arrive while the sheet is open, not to an older one.
  const seenResult = useRef(controls.screensIdentifyResult);
  useEffect(() => {
    const result = controls.screensIdentifyResult;
    if (!result || result === seenResult.current) return;
    seenResult.current = result;
    setWaiting(false);
    setNotice(identifyNotice(result));
  }, [controls.screensIdentifyResult]);

  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => setWaiting(false), IDENTIFY_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  useEffect(() => {
    if (open) return;
    setWaiting(false);
    setNotice(null);
  }, [open]);

  const identify = useCallback((): boolean => {
    const message = screensIdentifyMessage(manageRef.current);
    if (!message) return false;
    setNotice(null);
    setWaiting(true);
    if (sendRef.current(message)) return true;
    // Nothing was sent, so no answer is coming.
    setWaiting(false);
    setNotice(IDENTIFY_FAILED_NOTICE);
    return false;
  }, []);

  return { waiting, notice, identify };
};
