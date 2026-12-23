import React, { useEffect, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AnimatedModal } from './AnimatedModal';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { neuRaisedStyle } from '../theme/shadow';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export type ConfirmTone = 'default' | 'danger';

export type ConfirmSheetProps = {
  visible: boolean;
  icon: IconName;
  title: string;
  body: string;
  confirmLabel: string;
  /** `danger` paints the confirm button red, for actions that cut something off. */
  tone?: ConfirmTone;
  onCancel: () => void;
  onConfirm: () => void;
};

const BUTTON_HEIGHT = 52;
const DIALOG_MAX_WIDTH = 420;
const HANDLE_WIDTH = 48;
const HANDLE_HEIGHT = 5;
const ICON_SIZE = 44;

type Content = Pick<ConfirmSheetProps, 'icon' | 'title' | 'body' | 'confirmLabel' | 'tone'>;

/**
 * The shared layout for a "are you sure?" card: icon, title, body, Cancel and a confirm button.
 * A bottom sheet with a handle in portrait, a centred dialog in landscape.
 */
export const ConfirmSheet = ({
  visible,
  icon,
  title,
  body,
  confirmLabel,
  tone = 'default',
  onCancel,
  onConfirm
}: ConfirmSheetProps) => {
  const { colors } = useTheme();
  const { landscape } = useScreenLayout();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // Callers pass empty text once they close the sheet. Keep the last text while it slides away.
  const last = useRef<Content>({ icon, title, body, confirmLabel, tone });
  useEffect(() => {
    if (visible) last.current = { icon, title, body, confirmLabel, tone };
  }, [visible, icon, title, body, confirmLabel, tone]);
  const shown: Content = visible ? { icon, title, body, confirmLabel, tone } : last.current;
  const danger = shown.tone === 'danger';

  return (
    <AnimatedModal
      visible={visible}
      onClose={onCancel}
      variant={landscape ? 'center' : 'sheet'}
      backdropColor="rgba(0, 0, 0, 0.55)"
      closeLabel="Cancel"
    >
      <View
        style={[styles.card, landscape ? styles.dialog : styles.sheet]}
        accessibilityViewIsModal
      >
        {landscape ? null : <View style={styles.handle} />}
        <View style={styles.icon}>
          <Ionicons name={shown.icon} size={22} color={colors.onAccent} />
        </View>
        <Text style={styles.title} accessibilityRole="header">
          {shown.title}
        </Text>
        <Text style={styles.body}>{shown.body}</Text>
        <View style={styles.buttons}>
          <Pressable
            style={[styles.btn, styles.cancel]}
            onPress={onCancel}
            accessibilityRole="button"
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
          <Pressable
            style={[styles.btn, danger ? styles.confirmDanger : styles.confirm]}
            onPress={onConfirm}
            accessibilityRole="button"
          >
            <Text style={danger ? styles.confirmDangerText : styles.confirmText}>
              {shown.confirmLabel}
            </Text>
          </Pressable>
        </View>
      </View>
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
    icon: {
      height: ICON_SIZE,
      width: ICON_SIZE,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent
    },
    title: { ...typography.title, color: colors.textPrimary, textAlign: 'center' },
    body: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
    buttons: { alignSelf: 'stretch', flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
    btn: {
      flex: 1,
      minHeight: BUTTON_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill
    },
    // Raised, and no outline: the edge line of the raised style is switched off.
    cancel: { ...neuRaisedStyle(colors), borderWidth: 0 },
    cancelText: { ...typography.subtitle, color: colors.textPrimary },
    confirm: { backgroundColor: colors.accent },
    confirmText: { ...typography.subtitle, color: colors.onAccent },
    confirmDanger: { backgroundColor: colors.danger },
    confirmDangerText: { ...typography.subtitle, color: colors.onDanger }
  });
