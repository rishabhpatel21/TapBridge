import React, { Component, ReactNode, useMemo } from 'react';
import { View } from 'react-native';
import { useReducedMotion } from '../hooks/useReducedMotion';
import {
  LOTTIE_FINAL_PROGRESS,
  LottieTints,
  lottieModeFor,
  momentColorFilters
} from '../services/lottieMoment';
import { LottieName, lottieSource } from '../theme/lottie';

type LottieViewType = typeof import('lottie-react-native').default;

/** The native module may be missing from an older Dev Client build; then the icon shows instead. */
const loadLottieView = (): LottieViewType | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const module = require('lottie-react-native') as { default?: LottieViewType };
    return module.default ?? null;
  } catch {
    return null;
  }
};
const LottieView = loadLottieView();

type BoundaryProps = { fallback: ReactNode; children: ReactNode };
/** A native view that is not registered throws while rendering; this keeps that to the icon. */
class MomentBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

type Props = {
  name: LottieName;
  size: number;
  /** Theme colours for the layers named accent, danger and ink. */
  tints?: LottieTints;
  /** What shows when Lottie is not available: usually the same meaning as a plain icon. */
  fallback: ReactNode;
  onFinish?: () => void;
};

/**
 * Plays a small hand-made animation once. Under reduced motion it shows the finished frame, and
 * without the native module (or if the view fails) it shows `fallback`.
 */
export const LottieMoment = ({ name, size, tints = {}, fallback, onFinish }: Props) => {
  const reduceMotion = useReducedMotion();
  const mode = lottieModeFor(reduceMotion, LottieView !== null);
  const filters = useMemo(
    () => momentColorFilters(tints),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tints.accent, tints.danger, tints.ink]
  );
  if (mode === 'fallback' || LottieView === null) return <>{fallback}</>;

  return (
    <MomentBoundary fallback={fallback}>
      <View style={{ width: size, height: size }} accessibilityElementsHidden>
        <LottieView
          // A change of mode remounts the view, so a static frame never keeps playing.
          key={mode}
          source={lottieSource(name)}
          style={{ width: size, height: size }}
          colorFilters={filters}
          loop={false}
          autoPlay={mode === 'animated'}
          progress={mode === 'static' ? LOTTIE_FINAL_PROGRESS : undefined}
          onAnimationFinish={mode === 'animated' ? () => onFinish?.() : undefined}
          resizeMode="contain"
        />
      </View>
    </MomentBoundary>
  );
};
