import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenLayout, screenLayout } from '../services/screenLayout';

export type ScreenMetrics = ScreenLayout & {
  width: number;
  height: number;
  /** Side insets for notches and rounded corners; they move to the sides in landscape. */
  insetLeft: number;
  insetRight: number;
  /** Status bar height, which content must start below in both orientations. */
  insetTop: number;
};

export const useScreenLayout = (): ScreenMetrics => {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return {
    ...screenLayout(width, height),
    width,
    height,
    insetLeft: insets.left,
    insetRight: insets.right,
    insetTop: insets.top
  };
};
