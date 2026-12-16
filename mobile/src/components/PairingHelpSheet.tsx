import React, { useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { PAIRING_HELP_NOTE, PAIRING_HELP_STEPS } from '../services/pairingSteps';

type Props = {
  visible: boolean;
  onClose: () => void;
};

export const PairingHelpSheet = ({ visible, onClose }: Props) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { landscape } = useScreenLayout();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close help" />
      <View style={[styles.sheet, landscape && styles.sheetLandscape]}>
        <ScrollView
          contentContainerStyle={[
            styles.sheetContent,
            { paddingBottom: insets.bottom + spacing.md }
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.handle} />
          <Text style={styles.title}>How pairing works</Text>
          {PAIRING_HELP_STEPS.map((step, index) => (
            <View key={step} style={styles.stepRow}>
              <View style={styles.stepNum}>
                <Text style={styles.stepNumText}>{index + 1}</Text>
              </View>
              <Text style={styles.stepText}>{step}</Text>
            </View>
          ))}
          <Pressable onPress={onClose} style={styles.doneBtn} accessibilityRole="button">
            <Text style={styles.doneText}>Got it</Text>
          </Pressable>
          <Text style={styles.note}>{PAIRING_HELP_NOTE}</Text>
        </ScrollView>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.55)' },
    sheet: {
      maxHeight: '92%',
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      backgroundColor: colors.panel
    },
    sheetLandscape: {
      alignSelf: 'center',
      width: '100%',
      maxWidth: 560
    },
    sheetContent: {
      padding: spacing.lg,
      gap: spacing.sm
    },
    handle: {
      alignSelf: 'center',
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.outlineStrong,
      marginBottom: spacing.xs
    },
    title: { ...typography.title, color: colors.textPrimary, marginBottom: spacing.xs },
    stepRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    stepNum: {
      height: 28,
      width: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.glassStrong
    },
    stepNumText: { ...typography.label, color: colors.accentStrong },
    stepText: { ...typography.body, flex: 1, color: colors.textPrimary },
    doneBtn: {
      alignItems: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.pill,
      backgroundColor: colors.accent,
      marginTop: spacing.sm
    },
    doneText: { ...typography.subtitle, color: colors.onAccent },
    note: { ...typography.caption, textAlign: 'center', color: colors.textSecondary }
  });
