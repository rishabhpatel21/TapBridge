import React, { useMemo } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { PairingProgressStep } from '../types/pairing';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { fontFamily, typography } from '../theme/typography';

type Props = {
  visible: boolean;
  step: PairingProgressStep;
  pcName: string | null;
  message: string | null;
  onCancel: () => void;
  onDone: () => void;
};

const STEP_ORDER: { key: PairingProgressStep; label: string }[] = [
  { key: 'scanning_qr', label: 'Scanning QR' },
  { key: 'validating_pc', label: 'Validating PC information' },
  { key: 'connecting_tls', label: 'Establishing secure TLS connection' },
  { key: 'verifying_certificate', label: 'Verifying PC certificate' },
  { key: 'requesting_approval', label: 'Requesting pairing approval' },
  { key: 'waiting_approval', label: 'Waiting for PC owner' },
  { key: 'saving_credentials', label: 'Saving secure credentials' },
  { key: 'completed', label: 'Pairing completed' }
];

const isTerminalFailure = (step: PairingProgressStep) =>
  step === 'rejected' || step === 'expired' || step === 'cancelled' || step === 'failed';

export const PairingProgressModal = ({
  visible,
  step,
  pcName,
  message,
  onCancel,
  onDone
}: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const activeIdx = STEP_ORDER.findIndex((item) => item.key === step);
  const failed = isTerminalFailure(step);
  const completed = step === 'completed';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={completed || failed ? onDone : onCancel}>
      <View style={styles.backdrop}>
        <LinearGradient colors={[colors.panel, colors.bgElevated]} style={styles.card}>
          <View style={styles.heroIconWrap}>
            {completed ? (
              <Ionicons name="checkmark-circle" size={44} color={colors.success} />
            ) : failed ? (
              <Ionicons name="close-circle" size={44} color={colors.danger} />
            ) : (
              <ActivityIndicator size="large" color={colors.accent} />
            )}
          </View>

          <Text style={styles.title}>
            {completed
              ? `Paired with ${pcName ?? 'PC'}`
              : step === 'waiting_approval'
                ? 'Awaiting PC Approval...'
                : step === 'connecting_tls' || step === 'verifying_certificate'
                  ? 'Verifying PC Security Identity'
                  : failed
                    ? 'Pairing Not Completed'
                    : `Pairing with ${pcName ?? 'PC'}`}
          </Text>

          <Text style={styles.statusMessage}>
            {step === 'waiting_approval'
              ? `Approve "${pcName ?? 'TapBridge'}" prompt in TapBridge Desktop on your PC to finish pairing.`
              : message || 'Establishing secure pairing session...'}
          </Text>

          <View style={styles.stepsCard}>
            {STEP_ORDER.map((item, idx) => {
              const done = completed || (activeIdx >= 0 && idx < activeIdx);
              const current = !completed && !failed && item.key === step;
              return (
                <View key={item.key} style={styles.stepRow}>
                  <Ionicons
                    name={done ? 'checkmark-circle' : current ? 'radio-button-on' : 'ellipse-outline'}
                    size={16}
                    color={
                      done ? colors.success : current ? colors.accent : colors.textSecondary
                    }
                  />
                  <Text
                    style={[
                      styles.stepLabel,
                      (done || current) && styles.stepLabelActive
                    ]}
                  >
                    {item.label}
                  </Text>
                </View>
              );
            })}
          </View>

          <View style={styles.actions}>
            {completed ? (
              <Pressable style={styles.primaryBtn} onPress={onDone}>
                <Text style={styles.primaryBtnText}>Open Launcher</Text>
              </Pressable>
            ) : failed ? (
              <Pressable style={styles.secondaryBtn} onPress={onDone}>
                <Text style={styles.secondaryBtnText}>Dismiss</Text>
              </Pressable>
            ) : (
              <Pressable style={styles.secondaryBtn} onPress={onCancel}>
                <Text style={styles.secondaryBtnText}>Cancel Pairing</Text>
              </Pressable>
            )}
          </View>
        </LinearGradient>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(6, 10, 18, 0.8)',
      justifyContent: 'center',
      padding: spacing.lg
    },
    card: {
      borderRadius: radius.xl,
      padding: spacing.lg,
      borderWidth: 1,
      borderColor: colors.outline,
      gap: spacing.md
    },
    heroIconWrap: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingTop: spacing.xs
    },
    title: {
      ...typography.title,
      color: colors.textPrimary,
      textAlign: 'center'
    },
    statusMessage: {
      ...typography.body,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 20
    },
    stepsCard: {
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass,
      padding: spacing.md,
      gap: spacing.xs
    },
    stepRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: 2
    },
    stepLabel: {
      ...typography.caption,
      color: colors.textSecondary
    },
    stepLabelActive: {
      color: colors.textPrimary,
      fontFamily: fontFamily.semibold
    },
    actions: {
      flexDirection: 'row',
      justifyContent: 'center',
      paddingTop: spacing.xs
    },
    primaryBtn: {
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.xl,
      borderRadius: radius.md,
      backgroundColor: colors.accent
    },
    primaryBtnText: {
      ...typography.label,
      color: colors.onAccent
    },
    secondaryBtn: {
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.xl,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass
    },
    secondaryBtnText: {
      ...typography.label,
      color: colors.textPrimary
    }
  });
