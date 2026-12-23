import React, { useEffect, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AnimatedModal } from './AnimatedModal';
import { AppIconTile } from './AppIconTile';
import type { IconSpec } from '../types/launcher';
import type { RunningApp } from '../types/ws';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { closeSheetCopy } from '../services/runningApps';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { fontFamily, typography } from '../theme/typography';
import { neuRaisedStyle } from '../theme/shadow';

const ICON_SIZE = 44;
const BUTTON_HEIGHT = 52;
const DIALOG_MAX_WIDTH = 420;
const HANDLE_WIDTH = 48;
const HANDLE_HEIGHT = 5;

type Props = {
  /** The app to close, or null when the sheet is hidden. */
  app: RunningApp | null;
  icon?: IconSpec | null;
  onCancel: () => void;
  onClose: () => void;
  onForceClose: () => void;
};

/**
 * Asks how to close an app: Close lets it ask to save, Force close ends it at once. A bottom sheet
 * with a handle in portrait, a centred dialog in landscape. It sits on top of the running apps
 * pop-up, which is another AnimatedModal.
 */
export const CloseAppSheet = ({ app, icon, onCancel, onClose, onForceClose }: Props) => {
  const { colors } = useTheme();
  const { landscape } = useScreenLayout();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // The sheet keeps showing the last app while it slides away, after `app` has become null.
  const lastApp = useRef<RunningApp | null>(app);
  const lastIcon = useRef<IconSpec | null | undefined>(icon);
  useEffect(() => {
    if (app) {
      lastApp.current = app;
      lastIcon.current = icon;
    }
  }, [app, icon]);
  const shown = app ?? lastApp.current;
  const copy = shown ? closeSheetCopy(shown) : null;

  return (
    <AnimatedModal
      visible={app !== null}
      onClose={onCancel}
      variant={landscape ? 'center' : 'sheet'}
      backdropColor="rgba(0, 0, 0, 0.55)"
      closeLabel="Cancel"
    >
      {shown && copy ? (
        <View
          style={[styles.card, landscape ? styles.dialog : styles.sheet]}
          accessibilityViewIsModal
        >
          {landscape ? null : <View style={styles.handle} />}
          <AppIconTile name={shown.name} icon={app ? icon : lastIcon.current} size={ICON_SIZE} />
          <Text style={styles.title} accessibilityRole="header">
            {copy.title}
          </Text>
          <Text style={styles.body}>{copy.body}</Text>
          <View style={styles.buttons}>
            <Pressable
              style={[styles.btn, styles.cancel]}
              onPress={onCancel}
              accessibilityRole="button"
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[styles.btn, styles.confirm]}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={`Close ${shown.name}`}
            >
              <Text style={styles.confirmText}>Close</Text>
            </Pressable>
          </View>
          <Pressable
            style={[styles.btn, styles.force]}
            onPress={onForceClose}
            accessibilityRole="button"
            accessibilityLabel={`Force close ${shown.name}. Unsaved work is lost.`}
          >
            <Text style={styles.forceText}>Force close</Text>
          </Pressable>
        </View>
      ) : null}
    </AnimatedModal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    card: {
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.lg,
      backgroundColor: colors.panel
    },
    sheet: { borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
    dialog: {
      width: '100%',
      maxWidth: DIALOG_MAX_WIDTH,
      alignSelf: 'center',
      borderRadius: radius.xl
    },
    handle: {
      width: HANDLE_WIDTH,
      height: HANDLE_HEIGHT,
      borderRadius: radius.pill,
      backgroundColor: colors.outline,
      marginBottom: spacing.xs
    },
    title: {
      fontFamily: fontFamily.bold,
      fontSize: 22,
      color: colors.textPrimary,
      textAlign: 'center'
    },
    body: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
    buttons: { alignSelf: 'stretch', flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
    btn: {
      minHeight: BUTTON_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill
    },
    // Raised, and no outline: the edge line of the raised style is switched off.
    cancel: { flex: 1, ...neuRaisedStyle(colors), borderWidth: 0 },
    cancelText: { ...typography.subtitle, color: colors.textPrimary },
    confirm: { flex: 1, backgroundColor: colors.accent },
    confirmText: { ...typography.subtitle, color: colors.onAccent },
    force: { alignSelf: 'stretch', ...neuRaisedStyle(colors), borderWidth: 0 },
    forceText: { ...typography.subtitle, color: colors.danger }
  });
