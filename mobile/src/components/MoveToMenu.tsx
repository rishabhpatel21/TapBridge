import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { fontFamily, typography } from '../theme/typography';
import { neuRaisedStyle, softShadow } from '../theme/shadow';
import type { Screen } from '../types/ws';
import {
  MENU_ITEM_GAP_PX,
  MENU_ITEM_HEIGHT_PX,
  MENU_PADDING_PX,
  MENU_TITLE_HEIGHT_PX,
  menuItemLabel,
  menuPlacement,
  menuTitle,
  type Rect
} from '../services/runningApps';
import { MAX_SCREENS, screenTitle } from '../services/screens';

const FADE_MS = 120;
const NUMBER_SIZE = 24;
const MENU_RADIUS = 20;
const ITEM_RADIUS = 16;
const ACCENT_TINT = 0.14;
const TITLE_LEFT_PX = 10;

export type MoveMenuTarget = {
  appName: string;
  /** The screen the app is on now, or null when that is not known. */
  currentScreenId: string | null;
  button: Rect;
  row: Rect;
};

type Props = {
  target: MoveMenuTarget | null;
  screens: Screen[];
  onPick: (screenId: string) => void;
  onClose: () => void;
};

const tint = (hex: string, alpha: number): string => {
  const value = hex.replace('#', '');
  if (value.length !== 6) return hex;
  const channel = (index: number) => parseInt(value.slice(index, index + 2), 16);
  return `rgba(${channel(0)}, ${channel(2)}, ${channel(4)}, ${alpha})`;
};

/**
 * The small pop-over that asks which screen to move an app to. It lives in its own transparent
 * Modal over the running apps pop-up. A tap anywhere outside, or Android back, closes it.
 */
export const MoveToMenu = ({ target, screens, onPick, onClose }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const ordered = useMemo(
    () => [...screens].sort((a, b) => a.number - b.number).slice(0, MAX_SCREENS),
    [screens]
  );
  const fade = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(false);
  const landscape = window.width > window.height;

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => active && setReduceMotion(enabled))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!target) {
      fade.setValue(0);
      return;
    }
    if (reduceMotion) {
      fade.setValue(1);
      return;
    }
    Animated.timing(fade, { toValue: 1, duration: FADE_MS, useNativeDriver: true }).start();
  }, [target, fade, reduceMotion]);

  // A turn of the phone moves the row, so the menu would point at the wrong place: close it.
  const lastLandscape = useRef(landscape);
  useEffect(() => {
    if (lastLandscape.current !== landscape) {
      lastLandscape.current = landscape;
      if (target) onClose();
    }
  }, [landscape, target, onClose]);

  if (!target || ordered.length < 2) return null;

  const placement = menuPlacement({
    button: target.button,
    row: target.row,
    window,
    insets,
    itemCount: ordered.length,
    landscape
  });

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessibilityLabel="Close the screen list"
      />
      <Animated.View
        style={[
          styles.menu,
          {
            left: placement.left,
            top: placement.top,
            width: placement.width,
            maxHeight: placement.maxHeight,
            opacity: fade
          }
        ]}
      >
        <Text style={styles.title} numberOfLines={1} ellipsizeMode="tail">
          {menuTitle(target.appName)}
        </Text>
        <ScrollView
          style={styles.items}
          contentContainerStyle={styles.itemsContent}
          showsVerticalScrollIndicator={false}
        >
          {ordered.map((screen) => {
            const here = screen.id === target.currentScreenId;
            return (
              <Pressable
                key={screen.id}
                style={[styles.item, here && styles.itemHere]}
                onPress={() => (here ? onClose() : onPick(screen.id))}
                accessibilityRole="button"
                accessibilityLabel={menuItemLabel(screen, here)}
                accessibilityState={{ selected: here }}
              >
                <View style={[styles.number, here && styles.numberHere]}>
                  <Text style={[styles.numberText, here && styles.numberTextHere]}>
                    {screen.number}
                  </Text>
                </View>
                <Text style={styles.itemText} numberOfLines={1}>
                  {screenTitle(screen)}
                </Text>
                {here ? <Text style={styles.hereText}>Here now</Text> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </Animated.View>
    </Modal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    menu: {
      position: 'absolute',
      padding: MENU_PADDING_PX,
      borderRadius: MENU_RADIUS,
      backgroundColor: colors.panel,
      ...softShadow
    },
    title: {
      ...typography.label,
      color: colors.textSecondary,
      height: MENU_TITLE_HEIGHT_PX - MENU_PADDING_PX,
      paddingLeft: TITLE_LEFT_PX,
      paddingTop: 6
    },
    items: { flexGrow: 0 },
    itemsContent: { gap: MENU_ITEM_GAP_PX },
    item: {
      height: MENU_ITEM_HEIGHT_PX,
      borderRadius: ITEM_RADIUS,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingLeft: TITLE_LEFT_PX,
      paddingRight: 12
    },
    itemHere: { backgroundColor: tint(colors.accent, ACCENT_TINT) },
    number: {
      width: NUMBER_SIZE,
      height: NUMBER_SIZE,
      borderRadius: NUMBER_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      ...neuRaisedStyle(colors)
    },
    numberHere: { backgroundColor: colors.accent, shadowOpacity: 0, elevation: 0 },
    numberText: { fontFamily: fontFamily.semibold, fontSize: 12, color: colors.textPrimary },
    numberTextHere: { color: colors.onAccent },
    itemText: {
      flex: 1,
      fontFamily: fontFamily.semibold,
      fontSize: 14,
      color: colors.textPrimary
    },
    hereText: { fontFamily: fontFamily.semibold, fontSize: 11, color: colors.accent }
  });
