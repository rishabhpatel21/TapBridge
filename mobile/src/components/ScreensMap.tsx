import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import { AppIconTile } from './AppIconTile';
import type { IconSpec } from '../types/launcher';
import type { RunningApp, Screen } from '../types/ws';
import {
  MAP_NECK_HEIGHT,
  MAP_NECK_WIDTH,
  MAP_STAND_GAP,
  MAP_STAND_HEIGHT,
  MAX_MAP_ICONS,
  appsOnScreen,
  fitScreens,
  screenDrawing,
  sizeText,
  withAlpha
} from '../services/screens';
import { useTheme } from '../theme/ThemeContext';
import { fontFamily } from '../theme/typography';
import { neuInsetStyle } from '../theme/shadow';

const PANEL_RADIUS = 20;
const PANEL_PADDING = 16;
const SCREEN_RADIUS = 10;
const SCREEN_BORDER = 1.5;
const BORDER_ALPHA = 0.4;
const NUMBER_SIZE = 23;
const ICON_SIZE = 14;
const ICON_GAP = 3;
/** A screen drawn smaller than this shows only its number. */
const MIN_HEIGHT_FOR_ICONS = 46;

type Props = {
  screens: Screen[];
  apps: RunningApp[] | null;
  /** An icon for an id from the PC's app list (a row's appId). */
  iconFor: (id: string) => IconSpec | null;
  height: number;
};

/**
 * The PC's screens drawn the way they sit on the desk: each one a rounded box with its number
 * and the first apps that have a window on it, and a small stand underneath. Gaps between screens
 * stay visible even though Windows has them touching.
 */
export const ScreensMap = ({ screens, apps, iconFor, height }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const rects = useMemo(() => fitScreens(screens, box.width, box.height), [screens, box]);

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height: inner } = event.nativeEvent.layout;
    setBox((previous) =>
      previous.width === width && previous.height === inner ? previous : { width, height: inner }
    );
  };

  return (
    <View
      style={[styles.panel, { height }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Map of your PC's ${screens.length} ${screens.length === 1 ? 'screen' : 'screens'}`}
    >
      <View style={styles.inner} onLayout={onLayout}>
        {rects.map((rect) => {
          const screen = screens.find((candidate) => candidate.id === rect.id);
          if (!screen) return null;
          const { boxHeight, neck, stand } = screenDrawing(rect.height);
          const radius = Math.min(SCREEN_RADIUS, boxHeight / 4);
          const numberSize = Math.min(NUMBER_SIZE, Math.max(8, boxHeight * 0.4));
          const onScreen = appsOnScreen(apps, screen.id);
          const room = Math.floor((rect.width - 8 + ICON_GAP) / (ICON_SIZE + ICON_GAP));
          const iconCount =
            boxHeight >= MIN_HEIGHT_FOR_ICONS ? Math.min(MAX_MAP_ICONS, room, onScreen.length) : 0;
          return (
            <View
              key={rect.id}
              style={[
                styles.slot,
                { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
              ]}
              importantForAccessibility="no-hide-descendants"
            >
              <View style={[styles.screen, { height: boxHeight, borderRadius: radius }]}>
                <Text
                  style={[styles.number, { fontSize: numberSize }]}
                  maxFontSizeMultiplier={1}
                  numberOfLines={1}
                  accessibilityLabel={`Screen ${screen.number}, ${sizeText(screen)}`}
                >
                  {screen.number}
                </Text>
                {iconCount > 0 ? (
                  <View style={styles.icons}>
                    {onScreen.slice(0, iconCount).map((app) => (
                      <AppIconTile
                        key={app.id}
                        name={app.name}
                        icon={iconFor(app.appId ?? app.id)}
                        size={ICON_SIZE}
                      />
                    ))}
                  </View>
                ) : null}
              </View>
              {neck ? <View style={styles.neck} /> : null}
              {stand ? (
                <View
                  style={[
                    styles.stand,
                    neck ? styles.standOnNeck : null,
                    { width: Math.min(rect.width, Math.max(10, rect.width * 0.32)) }
                  ]}
                />
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    panel: {
      alignSelf: 'stretch',
      borderRadius: PANEL_RADIUS,
      padding: PANEL_PADDING,
      ...neuInsetStyle(colors)
    },
    inner: { flex: 1 },
    slot: { position: 'absolute', alignItems: 'center' },
    screen: {
      alignSelf: 'stretch',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
      overflow: 'hidden',
      borderWidth: SCREEN_BORDER,
      borderColor: withAlpha(colors.textSecondary, BORDER_ALPHA),
      backgroundColor: colors.glass
    },
    number: { fontFamily: fontFamily.bold, color: colors.textPrimary },
    icons: { flexDirection: 'row', gap: ICON_GAP },
    neck: {
      width: MAP_NECK_WIDTH,
      height: MAP_NECK_HEIGHT,
      backgroundColor: withAlpha(colors.textSecondary, BORDER_ALPHA)
    },
    stand: {
      height: MAP_STAND_HEIGHT,
      marginTop: MAP_STAND_GAP,
      borderRadius: MAP_STAND_HEIGHT,
      backgroundColor: withAlpha(colors.textSecondary, BORDER_ALPHA)
    },
    standOnNeck: { marginTop: 0 }
  });
