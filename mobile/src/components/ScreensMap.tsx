import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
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
  fitScreensWithMissing,
  screenDrawing,
  sizeText,
  withAlpha
} from '../services/screens';
import {
  NOT_FOUND_TEXT,
  captionFits,
  screenButtonLabel,
  type MissingScreen
} from '../services/placements';
import { useTheme } from '../theme/ThemeContext';
import { fontFamily } from '../theme/typography';
import { neuInsetStyle } from '../theme/shadow';

const noIcon = (): IconSpec | null => null;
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
const MIN_TOUCH = 44;
const CAPTION_SIDE_PX = 3;

type Props = {
  screens: Screen[];
  apps: RunningApp[] | null;
  /** An icon for an id from the PC's app list (a row's appId). */
  iconFor?: (id: string) => IconSpec | null;
  height: number;
  /** Screens a scene uses that are not connected: drawn dashed at the right end. */
  missing?: readonly MissingScreen[];
  /** Makes the screens buttons that choose one. */
  selection?: {
    selectedId: string | null;
    onSelect: (id: string) => void;
    /** The caption under each screen's number (MAIN, an app name or nothing). */
    captions: ReadonlyMap<string, string>;
  };
};

/**
 * The PC's screens drawn the way they sit on the desk: each one a rounded box with its number
 * and the first apps that have a window on it, and a small stand underneath. Gaps between screens
 * stay visible even though Windows has them touching.
 */
export const ScreensMap = ({
  screens,
  apps,
  iconFor = noIcon,
  height,
  missing = [],
  selection
}: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const rects = useMemo(
    () => fitScreensWithMissing(screens, missing, box.width, box.height),
    [screens, missing, box]
  );
  const connectedCount = screens.length;
  const totalCount = connectedCount + missing.length;

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height: inner } = event.nativeEvent.layout;
    setBox((previous) =>
      previous.width === width && previous.height === inner ? previous : { width, height: inner }
    );
  };

  return (
    <View
      style={[styles.panel, { height }]}
      accessible={!selection}
      accessibilityRole={selection ? 'radiogroup' : 'image'}
      accessibilityLabel={`Map of your PC's ${totalCount} ${totalCount === 1 ? 'screen' : 'screens'}`}
    >
      <View style={styles.inner} onLayout={onLayout}>
        {rects.map((rect) => {
          const gone = missing.find((candidate) => candidate.id === rect.id);
          const screen = screens.find((candidate) => candidate.id === rect.id);
          if (!screen && !gone) return null;
          const number = screen ? screen.number : (gone as MissingScreen).number;
          const chosen = selection?.selectedId === rect.id;
          const caption = selection ? (selection.captions.get(rect.id) ?? '') : '';
          const { boxHeight, neck, stand } = screenDrawing(rect.height);
          const radius = Math.min(SCREEN_RADIUS, boxHeight / 4);
          const numberSize = Math.min(NUMBER_SIZE, Math.max(8, boxHeight * 0.4));
          const onScreen = screen && !selection ? appsOnScreen(apps, screen.id) : [];
          const room = Math.floor((rect.width - 8 + ICON_GAP) / (ICON_SIZE + ICON_GAP));
          const iconCount =
            boxHeight >= MIN_HEIGHT_FOR_ICONS ? Math.min(MAX_MAP_ICONS, room, onScreen.length) : 0;
          const body = (
            <>
              <View
                style={[
                  styles.screen,
                  gone && styles.screenMissing,
                  chosen && styles.screenChosen,
                  { height: boxHeight, borderRadius: radius }
                ]}
              >
                <Text
                  style={[
                    styles.number,
                    gone && styles.numberMissing,
                    chosen && styles.numberChosen,
                    { fontSize: numberSize }
                  ]}
                  maxFontSizeMultiplier={1}
                  numberOfLines={1}
                  accessibilityLabel={
                    screen ? `Screen ${number}, ${sizeText(screen)}` : `Screen ${number}, not found`
                  }
                >
                  {number}
                </Text>
                {gone && captionFits('notFound', rect.width, boxHeight) ? (
                  <Text style={styles.notFound} maxFontSizeMultiplier={1} numberOfLines={1}>
                    {NOT_FOUND_TEXT}
                  </Text>
                ) : !gone && caption && captionFits('caption', rect.width, boxHeight) ? (
                  <Text style={styles.caption} maxFontSizeMultiplier={1} numberOfLines={1}>
                    {caption}
                  </Text>
                ) : null}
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
              {neck ? <View style={[styles.neck, gone && styles.faded]} /> : null}
              {stand ? (
                <View
                  style={[
                    styles.stand,
                    neck ? styles.standOnNeck : null,
                    gone && styles.faded,
                    { width: Math.min(rect.width, Math.max(10, rect.width * 0.32)) }
                  ]}
                />
              ) : null}
            </>
          );
          const slotStyle = [
            styles.slot,
            { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
          ];
          if (!selection) {
            return (
              <View key={rect.id} style={slotStyle} importantForAccessibility="no-hide-descendants">
                {body}
              </View>
            );
          }
          const hit = Math.max(0, Math.ceil((MIN_TOUCH - rect.width) / 2));
          const hitV = Math.max(0, Math.ceil((MIN_TOUCH - rect.height) / 2));
          return (
            <Pressable
              key={rect.id}
              style={slotStyle}
              hitSlop={{ left: hit, right: hit, top: hitV, bottom: hitV }}
              onPress={() => selection.onSelect(rect.id)}
              accessibilityRole="radio"
              accessibilityState={{ selected: chosen }}
              accessibilityLabel={
                screen ? screenButtonLabel(screen) : `Screen ${number}, not found`
              }
            >
              {body}
            </Pressable>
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
    screenMissing: {
      borderStyle: 'dashed',
      backgroundColor: 'transparent'
    },
    screenChosen: {
      borderWidth: 2,
      borderColor: colors.accent,
      backgroundColor: withAlpha(colors.accent, 0.14)
    },
    number: { fontFamily: fontFamily.bold, color: colors.textPrimary },
    numberMissing: { color: colors.textSecondary },
    numberChosen: { color: colors.accent },
    caption: {
      fontFamily: fontFamily.bold,
      fontSize: 9,
      letterSpacing: 0.6,
      paddingHorizontal: CAPTION_SIDE_PX,
      color: colors.textSecondary
    },
    notFound: {
      fontFamily: fontFamily.bold,
      fontSize: 9,
      paddingHorizontal: CAPTION_SIDE_PX,
      color: colors.textSecondary
    },
    faded: { opacity: 0.4 },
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
