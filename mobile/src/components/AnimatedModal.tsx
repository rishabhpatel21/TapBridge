import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { useScreenLayout } from '../hooks/useScreenLayout';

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
const ENTER_MS = 260;
const EXIT_MS = 200;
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
  variant,
  children,
  backdropColor = BACKDROP_DEFAULT,
  closeLabel = 'Close'
}: Props) => {
  const { height: windowHeight } = useWindowDimensions();
  const { colors } = useTheme();
  const { tablet } = useScreenLayout();
  const insets = useSafeAreaInsets();
  const progress = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(progress, {
        toValue: 1,
        duration: ENTER_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true
      }).start();
      return;
    }
    Animated.timing(progress, {
      toValue: 0,
      duration: EXIT_MS,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true
    }).start(({ finished }) => {
      if (finished) setMounted(false);
    });
  }, [visible, progress]);

  if (!mounted) return null;

  const contentStyle =
    variant === 'sheet'
      ? {
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [windowHeight, 0]
              })
            }
          ]
        }
      : {
          opacity: progress,
          transform: [
            {
              scale: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [CENTER_SCALE_FROM, 1]
              })
            }
          ]
        };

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
        style={[StyleSheet.absoluteFill, { backgroundColor: backdropColor, opacity: progress }]}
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
            contentStyle
          ]}
        >
          <View style={styles.body}>{children}</View>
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
  centerLayout: { justifyContent: 'center', padding: CENTER_PADDING_PX }
});
