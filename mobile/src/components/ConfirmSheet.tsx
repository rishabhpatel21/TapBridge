import React, { useMemo } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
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

/** The shared layout for a "are you sure?" card: icon, title, body, Cancel and a confirm button. */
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
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable
        style={styles.backdrop}
        onPress={onCancel}
        accessibilityRole="button"
        accessibilityLabel="Cancel"
      />
      <View style={styles.center} pointerEvents="box-none">
        <View style={styles.card} accessibilityViewIsModal>
          <View style={styles.icon}>
            <Ionicons name={icon} size={22} color={colors.onAccent} />
          </View>
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          <Text style={styles.body}>{body}</Text>
          <View style={styles.buttons}>
            <Pressable
              style={[styles.btn, styles.cancel]}
              onPress={onCancel}
              accessibilityRole="button"
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[styles.btn, tone === 'danger' ? styles.confirmDanger : styles.confirm]}
              onPress={onConfirm}
              accessibilityRole="button"
            >
              <Text style={tone === 'danger' ? styles.confirmDangerText : styles.confirmText}>
                {confirmLabel}
              </Text>
            </Pressable>
          </View>
        </View>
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
    icon: {
      height: 44,
      width: 44,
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
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.pill
    },
    cancel: { borderWidth: 1, borderColor: colors.outlineStrong },
    cancelText: { ...typography.subtitle, color: colors.textPrimary },
    confirm: { backgroundColor: colors.accent },
    confirmText: { ...typography.subtitle, color: colors.onAccent },
    confirmDanger: { backgroundColor: colors.danger },
    confirmDangerText: { ...typography.subtitle, color: colors.onDanger }
  });
