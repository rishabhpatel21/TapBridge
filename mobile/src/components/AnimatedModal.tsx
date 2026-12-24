import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions
} from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { useReducedMotion } from '../hooks/useReducedMotion';
import {
  DIALOG_SCALE_FROM,
  EASE_IN,
  EASE_OUT,
  ENTER_MS,
  EXIT_MS,
  modalPresentation,
  motionDuration
} from '../theme/motion';

export type AnimatedModalVariant = 'sheet' | 'center';

type Props = {
  visible: boolean;
  onClose: () => void;
  variant: AnimatedModalVariant;
  children: React.ReactNode;
  /** Dim colour behind the content. Defaults to a light dim. */
  backdropColor?: string;
  closeLabel?: string;
};

const BACKDROP_DEFAULT = 'rgba(0, 0, 0, 0.4)';
const CENTER_SCALE_FROM = 0.94;
const CENTER_PADDING_PX = 16;
/** Widest a sheet grows, in dp, so it stays readable in landscape and on tablets. */
const SHEET_MAX_WIDTH = 640;
/** Widest a centred dialog grows on tablets; the widest dialog (scene editor) is 820. */
const CENTER_MAX_WIDTH_TABLET = 820;

/**
 * Modal wrapper that animates the backdrop and the content separately.
 *
 * The native Modal "slide" animation moves the whole window, backdrop
 * included, so a half-height sheet looks like a full screen rising from the
 * bottom. Here the Modal itself never animates: the backdrop fades while the
 * sheet slides up only by its own height (or a centred card fades and scales).
 */
export const AnimatedModal = ({
  visible,
  onClose,
  variant: requested,
  children,
  backdropColor = BACKDROP_DEFAULT,
  closeLabel = 'Close'
}: Props) => {
  const { height: windowHeight } = useWindowDimensions();
  const { colors } = useTheme();
  const { tablet } = useScreenLayout();
  const insets = useSafeAreaInsets();
  // On tablets a sheet is a centred dialog that scales in instead of rising from the bottom.
  const variant = modalPresentation(requested, tablet);
  const tabletSheet = tablet && requested === 'sheet';
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      progress.value = withTiming(1, {
        duration: motionDuration(ENTER_MS, reduceMotion),
        easing: Easing.bezier(...EASE_OUT)
      });
      return;
    }
    progress.value = withTiming(
      0,
      { duration: motionDuration(EXIT_MS, reduceMotion), easing: Easing.bezier(...EASE_IN) },
      (finished) => {
        if (finished) scheduleOnRN(setMounted, false);
      }
    );
  }, [visible, progress, reduceMotion]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(progress.value, [0, 1], [windowHeight, 0]) }]
  }));
  const centerStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      {
        scale: interpolate(
          progress.value,
          [0, 1],
          [tabletSheet ? DIALOG_SCALE_FROM : CENTER_SCALE_FROM, 1]
        )
      }
    ]
  }));
  const contentStyle = variant === 'sheet' ? sheetStyle : centerStyle;

  if (!mounted) return null;

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, { backgroundColor: backdropColor }, backdropStyle]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel={closeLabel}
        />
      </Animated.View>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.layout, variant === 'sheet' ? styles.sheetLayout : styles.centerLayout]}
        pointerEvents="box-none"
      >
        <Animated.View
          style={[
            variant === 'sheet' ? styles.sheet : styles.center,
            // Tablets keep centred dialogs from stretching across a wide window.
            tablet && variant === 'center' && styles.centerTablet,
            tabletSheet && styles.tabletSheetWidth,
            contentStyle
          ]}
        >
          <View style={[styles.body, tabletSheet && styles.tabletSheetBody]}>{children}</View>
          {variant === 'sheet' ? (
            // Fills the gesture bar or button bar area so the sheet reaches the screen edge.
            <View style={{ height: insets.bottom, backgroundColor: colors.panel }} />
          ) : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  layout: { flex: 1 },
  sheetLayout: { justifyContent: 'flex-end' },
  // The cap sits here because this parent has a real height. A percentage on the sheet itself is
  // measured against the sheet's own content, which cuts off the end and leaves a gap below.
  sheet: { width: '100%', maxWidth: SHEET_MAX_WIDTH, maxHeight: '92%', alignSelf: 'center' },
  center: { maxHeight: '100%' },
  centerTablet: { width: '100%', maxWidth: CENTER_MAX_WIDTH_TABLET, alignSelf: 'center' },
  body: { flexShrink: 1 },
  // A sheet shown as a dialog needs its bottom corners rounded too.
  tabletSheetWidth: { maxWidth: SHEET_MAX_WIDTH },
  tabletSheetBody: { borderRadius: 28, overflow: 'hidden' },
  centerLayout: { justifyContent: 'center', padding: CENTER_PADDING_PX }
});
