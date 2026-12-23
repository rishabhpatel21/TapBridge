import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import {
  formatCodeInput,
  normalizePairingCode,
  parsePcAddress,
  pcAddressFromLastNumber
} from '../services/codePairing';
import { LocalNetwork, readLocalNetwork } from '../services/localNetwork';
import { PairingQrPayload } from '../types/pairing';
import { AnimatedModal } from './AnimatedModal';
import { useTheme } from '../theme/ThemeContext';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

import { neuRaisedStyle, neuInsetStyle } from '../theme/shadow';
const CODE_VALIDITY_MS = 120_000;

const BACKDROP = 'rgba(6, 10, 18, 0.55)';
const CARD_MAX_WIDTH_TABLET = 520;

type Props = {
  visible: boolean;
  onClose: () => void;
  onSubmit: (target: PairingQrPayload, code: string) => void;
};

export const CodePairModal = ({ visible, onClose, onSubmit }: Props) => {
  const { colors } = useTheme();
  const { tablet } = useScreenLayout();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [network, setNetwork] = useState<LocalNetwork | null>(null);
  const [fullAddress, setFullAddress] = useState(false);
  const [lastNumber, setLastNumber] = useState('');
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  // The phone can change network between attempts, so it is read each time the dialog opens.
  useEffect(() => {
    if (!visible) return;
    let active = true;
    setNetwork(null);
    setFullAddress(false);
    setLastNumber('');
    setCode('');
    setError(null);
    void readLocalNetwork().then((result) => {
      if (active) setNetwork(result);
    });
    return () => {
      active = false;
    };
  }, [visible]);

  const prefix = network?.prefix ?? null;
  const asksLastNumber = !fullAddress && (network === null || prefix !== null);

  const handleSubmit = () => {
    const pc = asksLastNumber
      ? prefix && pcAddressFromLastNumber(prefix, lastNumber)
      : parsePcAddress(address);
    if (!pc) {
      setError(
        asksLastNumber
          ? 'Enter the last number of the PC address, from 0 to 255.'
          : 'Enter the PC address shown next to the code, like 192.168.1.20.'
      );
      return;
    }
    const normalized = normalizePairingCode(code);
    if (!normalized) {
      setError('Enter the 8 character code shown on your PC.');
      return;
    }
    setError(null);
    onClose();
    onSubmit(
      {
        protocolVersion: 3,
        ip: pc.host,
        port: pc.port,
        useTls: true,
        pcId: '',
        pcName: 'your PC',
        pinFormat: 'spki-sha256',
        spkiPin: '',
        certFingerprint: '',
        sessionId: '',
        challenge: '',
        expiresAt: Date.now() + CODE_VALIDITY_MS
      },
      normalized
    );
  };

  return (
    <AnimatedModal visible={visible} onClose={onClose} variant="center" backdropColor={BACKDROP}>
      <LinearGradient
        colors={[colors.panel, colors.bgElevated]}
        style={[styles.card, tablet && styles.cardTablet]}
      >
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <Ionicons name="keypad-outline" size={20} color={colors.accent} />
            <Text style={styles.title}>Pair with a code</Text>
          </View>
          <Pressable
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={20} color={colors.textPrimary} />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.subtitle}>
            On your PC, open Pair and choose Can&apos;t scan? Then type what it shows here. You
            still approve this phone on your PC.
          </Text>

          {network?.onMobileData ? (
            <View style={styles.errorBanner} accessibilityRole="alert">
              <Ionicons name="wifi-outline" size={18} color={colors.danger} />
              <Text style={styles.errorText}>
                This phone is on mobile data. Connect it to the same Wi-Fi as your PC first.
              </Text>
            </View>
          ) : null}

          {asksLastNumber ? (
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Last number of the PC address</Text>
              <View style={styles.addressRow}>
                <Text style={styles.addressPrefix}>{prefix ?? '…'}</Text>
                <TextInput
                  style={styles.lastNumberInput}
                  value={lastNumber}
                  onChangeText={(value) => setLastNumber(value.replace(/\D/g, ''))}
                  placeholder="20"
                  placeholderTextColor={colors.textSecondary}
                  keyboardType="number-pad"
                  maxLength={3}
                  accessibilityLabel="Last number of the PC address"
                />
              </View>
              <Pressable
                onPress={() => {
                  setAddress(prefix ?? '');
                  setFullAddress(true);
                  setError(null);
                }}
                accessibilityRole="button"
                hitSlop={spacing.xs}
              >
                <Text style={styles.addressLink}>
                  Starts differently on your PC? Enter the full address
                </Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>PC address</Text>
              <TextInput
                style={styles.input}
                value={address}
                onChangeText={setAddress}
                placeholder="192.168.1.20"
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="numbers-and-punctuation"
                accessibilityLabel="PC address"
              />
            </View>
          )}

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Code</Text>
            <TextInput
              style={[styles.input, styles.codeInput]}
              value={code}
              onChangeText={(value) => setCode(formatCodeInput(value))}
              placeholder="XXXX-XXXX"
              placeholderTextColor={colors.textSecondary}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={9}
            />
          </View>

          {error ? (
            <View style={styles.errorBanner} accessibilityRole="alert">
              <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.actions}>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={handleSubmit}>
              <Text style={styles.primaryBtnText}>Pair</Text>
            </Pressable>
          </View>
        </ScrollView>
      </LinearGradient>
    </AnimatedModal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    cardTablet: { width: '100%', maxWidth: CARD_MAX_WIDTH_TABLET, alignSelf: 'center' },
    card: {
      flexShrink: 1,
      borderRadius: radius.xl,
      padding: spacing.lg,
      borderWidth: 1,
      borderColor: colors.outline,
      gap: spacing.md
    },
    body: { gap: spacing.md },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    title: { ...typography.title, color: colors.textPrimary },
    subtitle: { ...typography.caption, color: colors.textSecondary, lineHeight: 16 },
    closeBtn: {
      width: 34,
      height: 34,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      ...neuRaisedStyle(colors)
    },
    fieldGroup: { gap: spacing.xs },
    label: { ...typography.label, color: colors.textSecondary },
    input: {
      ...typography.body,
      color: colors.textPrimary,
      ...neuInsetStyle(colors),
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm
    },
    codeInput: { fontSize: 22, letterSpacing: 4, textAlign: 'center' },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      padding: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.danger
    },
    errorText: { ...typography.caption, color: colors.danger, flex: 1 },
    actions: { flexDirection: 'row', gap: spacing.sm },
    secondaryBtn: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.outline
    },
    secondaryBtnText: { ...typography.subtitle, color: colors.textPrimary },
    primaryBtn: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.pill,
      backgroundColor: colors.accent
    },
    primaryBtnText: { ...typography.subtitle, color: colors.onAccent },
    addressRow: {
      flexDirection: 'row',
      alignItems: 'center',
      ...neuInsetStyle(colors),
      borderRadius: radius.md,
      paddingHorizontal: spacing.md
    },
    addressPrefix: { ...typography.body, color: colors.textSecondary },
    lastNumberInput: {
      ...typography.body,
      flex: 1,
      minWidth: 0,
      color: colors.textPrimary,
      paddingHorizontal: 0,
      paddingVertical: spacing.sm
    },
    addressLink: {
      ...typography.caption,
      color: colors.textSecondary,
      textDecorationLine: 'underline'
    }
  });
