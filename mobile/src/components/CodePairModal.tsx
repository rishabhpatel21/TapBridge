import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { formatCodeInput, normalizePairingCode, parsePcAddress } from '../services/codePairing';
import { PairingQrPayload } from '../types/pairing';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

const CODE_VALIDITY_MS = 120_000;

type Props = {
  visible: boolean;
  onClose: () => void;
  onSubmit: (target: PairingQrPayload, code: string) => void;
  /** Opens the technical pairing form for people who need it. */
  onAdvanced: () => void;
};

export const CodePairModal = ({ visible, onClose, onSubmit, onAdvanced }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = () => {
    const pc = parsePcAddress(address);
    if (!pc) {
      setError('Enter the PC address shown next to the code, like 192.168.1.20:5050.');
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
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <LinearGradient colors={[colors.panel, colors.bgElevated]} style={styles.card}>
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

          <Text style={styles.subtitle}>
            Open Pair on TapBridge Desktop. Type the PC address and the code it shows. You still
            approve this phone on your PC.
          </Text>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>PC address</Text>
            <TextInput
              style={styles.input}
              value={address}
              onChangeText={setAddress}
              placeholder="192.168.1.20:5050"
              placeholderTextColor={colors.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="numbers-and-punctuation"
            />
          </View>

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

          <Pressable
            onPress={() => {
              onClose();
              onAdvanced();
            }}
            accessibilityRole="button"
          >
            <Text style={styles.advancedLink}>Advanced: paste a pairing link</Text>
          </Pressable>
        </LinearGradient>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(6, 10, 18, 0.78)',
      justifyContent: 'center',
      padding: spacing.md
    },
    card: {
      borderRadius: radius.xl,
      padding: spacing.lg,
      borderWidth: 1,
      borderColor: colors.outline,
      gap: spacing.md
    },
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
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass
    },
    fieldGroup: { gap: spacing.xs },
    label: { ...typography.label, color: colors.textSecondary },
    input: {
      ...typography.body,
      color: colors.textPrimary,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass,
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
    advancedLink: {
      ...typography.caption,
      color: colors.textSecondary,
      textAlign: 'center',
      textDecorationLine: 'underline'
    }
  });
