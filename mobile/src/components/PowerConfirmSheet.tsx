import React, { useMemo } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { powerConfirmCopy } from '../services/systemActions';

type PowerAction = 'system.lock' | 'system.sleep';

type Props = {
  action: PowerAction | null;
  pcName: string;
  onCancel: () => void;
  onConfirm: (action: PowerAction) => void;
};

export const PowerConfirmSheet = ({ action, pcName, onCancel, onConfirm }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const copy = action ? powerConfirmCopy(action, pcName) : null;

  return (
    <Modal visible={action !== null} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel} accessibilityLabel="Cancel" />
      <View style={styles.center} pointerEvents="box-none">
        {copy && action ? (
          <View style={styles.card}>
            <View style={styles.icon}>
              <Ionicons
                name={action === 'system.lock' ? 'lock-closed' : 'moon'}
                size={22}
                color={colors.onAccent}
              />
            </View>
            <Text style={styles.title}>{copy.title}</Text>
            <Text style={styles.body}>{copy.body}</Text>
            <View style={styles.buttons}>
              <Pressable style={[styles.btn, styles.cancel]} onPress={onCancel}>
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.btn, styles.confirm]}
                onPress={() => onConfirm(action)}
                accessibilityRole="button"
              >
                <Text style={styles.confirmText}>{copy.confirmLabel}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
};

import { neuRaisedStyle, neuInsetStyle } from '../theme/shadow';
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
    buttons: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
    btn: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.pill
    },
    cancel: { borderWidth: 1, borderColor: colors.outlineStrong },
    cancelText: { ...typography.subtitle, color: colors.textPrimary },
    confirm: { backgroundColor: colors.accent },
    confirmText: { ...typography.subtitle, color: colors.onAccent }
  });
