import React, { useMemo } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIconTile } from './AppIconTile';
import type { IconSpec } from '../types/launcher';
import type { RunningApp } from '../types/ws';
import { closeSheetCopy } from '../services/runningApps';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { fontFamily, typography } from '../theme/typography';
import { neuRaisedStyle } from '../theme/shadow';

const ICON_SIZE = 44;
const BUTTON_HEIGHT = 52;

type Props = {
  /** The app to close, or null when the sheet is hidden. */
  app: RunningApp | null;
  icon?: IconSpec | null;
  onCancel: () => void;
  onClose: () => void;
  onForceClose: () => void;
};

/**
 * Asks how to close an app: Close lets it ask to save, Force close ends it at once. It uses the
 * same card as ConfirmSheet, with a second button row because there are two ways to close.
 */
export const CloseAppSheet = ({ app, icon, onCancel, onClose, onForceClose }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const copy = app ? closeSheetCopy(app) : null;

  return (
    <Modal visible={app !== null} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable
        style={styles.backdrop}
        onPress={onCancel}
        accessibilityRole="button"
        accessibilityLabel="Cancel"
      />
      <View style={styles.center} pointerEvents="box-none">
        {app && copy ? (
          <View style={styles.card} accessibilityViewIsModal>
            <AppIconTile name={app.name} icon={icon} size={ICON_SIZE} />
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
                accessibilityLabel={`Close ${app.name}`}
              >
                <Text style={styles.confirmText}>Close</Text>
              </Pressable>
            </View>
            <Pressable
              style={[styles.btn, styles.force]}
              onPress={onForceClose}
              accessibilityRole="button"
              accessibilityLabel={`Force close ${app.name}. Unsaved work is lost.`}
            >
              <Text style={styles.forceText}>Force close</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </Modal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 0, 0, 0.55)' },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
    card: {
      width: '100%',
      maxWidth: 420,
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.lg,
      borderRadius: radius.xl,
      ...neuRaisedStyle(colors)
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
    cancel: { flex: 1, borderWidth: 1, borderColor: colors.outlineStrong },
    cancelText: { ...typography.subtitle, color: colors.textPrimary },
    confirm: { flex: 1, backgroundColor: colors.accent },
    confirmText: { ...typography.subtitle, color: colors.onAccent },
    force: {
      alignSelf: 'stretch',
      borderWidth: 1,
      borderColor: colors.danger
    },
    forceText: { ...typography.subtitle, color: colors.danger }
  });
