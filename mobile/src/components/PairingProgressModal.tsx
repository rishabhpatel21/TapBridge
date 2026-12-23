import React, { useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { isTerminalFailure } from '../services/pairingSteps';
import { PairingProgressStep } from '../types/pairing';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

type Props = {
  visible: boolean;
  step: PairingProgressStep;
  pcName: string | null;
  message: string | null;
  onCancel: () => void;
  onDone: () => void;
};

import { neuRaisedStyle, neuInsetStyle } from '../theme/shadow';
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

const RING_SIZES = [260, 200, 140];
const STAGE_HEIGHT_PX = 300;
const TABLET_PORTRAIT_STAGE_SCALE = 1.25;
const TABLET_COLUMN_MAX_WIDTH_PX = 560;
const DISC_SIZE = 96;
const LANDSCAPE_RING_SCALE = 0.55; // rings shrink so the stage fits a short screen

export const PairingProgressModal = ({
  visible,
  step,
  pcName,
  message,
  onCancel,
  onDone
}: Props) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { landscape, tablet } = useScreenLayout();
  // Tablets centre a column and enlarge the rings; landscape tablets are tall enough for full size.
  const tabletScale = landscape ? 1 : TABLET_PORTRAIT_STAGE_SCALE;
  const styles = useMemo(() => createStyles(colors), [colors]);

  const failed = isTerminalFailure(step);
  const completed = step === 'completed';

  const title = completed
    ? `Paired with ${pcName ?? 'PC'}`
    : step === 'waiting_approval'
      ? 'Waiting for approval'
      : step === 'connecting_tls' || step === 'verifying_certificate'
        ? 'Verifying your PC'
        : failed
          ? 'Pairing not completed'
          : `Pairing with ${pcName ?? 'PC'}`;
  const detail =
    step === 'waiting_approval'
      ? `Approve this phone in TapBridge Desktop on ${pcName ?? 'your PC'} to finish pairing.`
      : message || 'Setting up a secure pairing session...';
  const stepLabel = STEP_ORDER.find((item) => item.key === step)?.label ?? title;
  const icon = completed ? 'checkmark' : failed ? 'close' : 'phone-portrait-outline';

  return (
    <Modal
      visible={visible}
      animationType="fade"
      onRequestClose={completed || failed ? onDone : onCancel}
    >
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[
          styles.screenContent,
          {
            paddingTop: insets.top,
            paddingBottom: insets.bottom + spacing.md,
            paddingLeft: insets.left,
            paddingRight: insets.right
          },
          landscape && !tablet && styles.screenContentLandscape,
          tablet && styles.screenContentTablet
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.stage,
            landscape && !tablet && styles.stageLandscape,
            tablet && { height: Math.round(STAGE_HEIGHT_PX * tabletScale) }
          ]}
        >
          {RING_SIZES.map((baseSize) => {
            const size = tablet
              ? Math.round(baseSize * tabletScale)
              : landscape
                ? Math.round(baseSize * LANDSCAPE_RING_SCALE)
                : baseSize;
            return (
              <View
                key={size}
                style={[
                  styles.ring,
                  {
                    height: size,
                    width: size,
                    borderRadius: size / 2,
                    opacity: completed || failed ? 0.4 : 1
                  }
                ]}
              />
            );
          })}
          <View style={[styles.disc, failed && styles.discFailed]}>
            <Ionicons name={icon} size={36} color={failed ? colors.danger : colors.onAccent} />
          </View>
        </View>

        <Text style={styles.title}>{title}</Text>
        <Text style={styles.detail}>{detail}</Text>

        <View style={styles.pcCard}>
          <View style={styles.pcRow}>
            <View style={styles.pcIcon}>
              <Ionicons name="desktop-outline" size={20} color={colors.textPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.pcName} numberOfLines={1}>
                {pcName ?? 'TapBridge PC'}
              </Text>
              <Text style={styles.pcMeta}>Secure pairing</Text>
            </View>
          </View>
          <View style={styles.stepPill}>
            <Text style={styles.stepPillText}>
              {failed ? message || 'Pairing failed' : stepLabel}
            </Text>
          </View>
        </View>

        <View style={styles.actions}>
          {completed ? (
            <Pressable style={styles.primaryBtn} onPress={onDone}>
              <Text style={styles.primaryBtnText}>Open launcher</Text>
            </Pressable>
          ) : failed ? (
            <Pressable style={styles.outlineBtn} onPress={onDone}>
              <Text style={styles.outlineBtnText}>Dismiss</Text>
            </Pressable>
          ) : (
            <Pressable style={styles.outlineBtn} onPress={onCancel}>
              <Text style={styles.outlineBtnText}>Cancel</Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </Modal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.bg
    },
    screenContent: {
      flexGrow: 1,
      paddingHorizontal: spacing.md
    },
    screenContentTablet: {
      alignSelf: 'center',
      width: '100%',
      maxWidth: TABLET_COLUMN_MAX_WIDTH_PX
    },
    screenContentLandscape: {
      alignSelf: 'center',
      width: '100%',
      maxWidth: 560
    },
    stageLandscape: {
      height: 150,
      marginTop: spacing.sm
    },
    stage: {
      height: 300,
      marginTop: spacing.xxl,
      alignItems: 'center',
      justifyContent: 'center'
    },
    ring: {
      position: 'absolute',
      borderWidth: 1,
      borderColor: colors.outlineStrong
    },
    disc: {
      height: DISC_SIZE,
      width: DISC_SIZE,
      borderRadius: DISC_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent
    },
    discFailed: {
      backgroundColor: colors.glassStrong,
      borderWidth: 1,
      borderColor: colors.danger
    },
    title: {
      ...typography.display,
      textAlign: 'center',
      color: colors.textPrimary
    },
    detail: {
      ...typography.body,
      textAlign: 'center',
      color: colors.textSecondary,
      marginTop: spacing.sm,
      paddingHorizontal: spacing.md
    },
    pcCard: {
      marginTop: spacing.lg,
      padding: spacing.sm,
      gap: spacing.sm,
      borderRadius: radius.md,
      ...neuRaisedStyle(colors)
    },
    pcRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    pcIcon: {
      height: 40,
      width: 40,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.glassStrong
    },
    pcName: { ...typography.subtitle, color: colors.textPrimary },
    pcMeta: { ...typography.caption, color: colors.textSecondary },
    stepPill: {
      alignItems: 'center',
      paddingVertical: spacing.xs,
      borderRadius: radius.sm,
      backgroundColor: colors.glassStrong
    },
    stepPillText: { ...typography.label, color: colors.accentStrong },
    actions: { marginTop: 'auto' },
    primaryBtn: {
      alignItems: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.pill,
      backgroundColor: colors.accent
    },
    primaryBtnText: { ...typography.subtitle, color: colors.onAccent },
    outlineBtn: {
      alignItems: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.outlineStrong
    },
    outlineBtnText: { ...typography.subtitle, color: colors.textPrimary }
  });
