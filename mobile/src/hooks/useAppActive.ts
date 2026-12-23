import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** True while the app is in front. Timers and polling stop when it goes to the background. */
export const useAppActive = (): boolean => {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) =>
      setActive(next === 'active')
    );
    return () => subscription.remove();
  }, []);
  return active;
};
