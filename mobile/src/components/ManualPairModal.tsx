import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { isInsecureDevWsAllowed, parsePairingQr } from '../services/qrParser';
import { PairingQrPayload } from '../types/pairing';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

type Props = {
  visible: boolean;
  onClose: () => void;
  onSubmit: (payload: PairingQrPayload) => void;
};

export const ManualPairModal = ({ visible, onClose, onSubmit }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [mode, setMode] = useState<'uri' | 'fields'>('uri');
  const [uriInput, setUriInput] = useState('');
  const [ip, setIp] = useState('');
  const [port, setPort] = useState('5050');
  const [pcId, setPcId] = useState('');
  const [pcName, setPcName] = useState('TapBridge PC');
  const [spkiPin, setSpkiPin] = useState('');
  const [fingerprint, setFingerprint] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [challenge, setChallenge] = useState('');
  const [useTls, setUseTls] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = () => {
    setError(null);
    let candidate = uriInput.trim();
    if (mode === 'fields') {
      const exp = Date.now() + 120_000;
      const params = new URLSearchParams({
        v: '3',
        ip: ip.trim(),
        port: port.trim() || '5050',
        tls: useTls ? '1' : '0',
        pcId: pcId.trim(),
        pcName: pcName.trim() || 'TapBridge PC',
        pinAlg: 'spki-sha256',
        pin: spkiPin.trim(),
        fp: fingerprint.trim(),
        sid: sessionId.trim(),
        chal: challenge.trim(),
        exp: String(exp)
      });
      candidate = `tapbridge://pair?${params.toString()}`;
    }

    const parsed = parsePairingQr(candidate);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }

    onClose();
    onSubmit(parsed.payload);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <LinearGradient colors={[colors.panel, colors.bgElevated]} style={styles.card}>
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Ionicons name="key-outline" size={20} color={colors.accent} />
              <Text style={styles.title}>Manual Pairing</Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={colors.textPrimary} />
            </Pressable>
          </View>

          <Text style={styles.subtitle}>
            Manual pairing uses the temporary challenge & certificate fingerprint from TapBridge
            Desktop and still requires PC owner approval.
          </Text>

          <View style={styles.modeTabs}>
            <Pressable
              style={[styles.modeTab, mode === 'uri' && styles.modeTabActive]}
              onPress={() => {
                setMode('uri');
                setError(null);
              }}
            >
              <Text style={[styles.modeTabText, mode === 'uri' && styles.modeTabTextActive]}>
                Paste Pairing URI
              </Text>
            </Pressable>
            <Pressable
              style={[styles.modeTab, mode === 'fields' && styles.modeTabActive]}
              onPress={() => {
                setMode('fields');
                setError(null);
              }}
            >
              <Text style={[styles.modeTabText, mode === 'fields' && styles.modeTabTextActive]}>
                Enter Fields
              </Text>
            </Pressable>
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
            {mode === 'uri' ? (
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Pairing URI (tapbridge://pair?...)</Text>
                <TextInput
                  style={[styles.input, styles.multilineInput]}
                  multiline
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={uriInput}
                  onChangeText={setUriInput}
                  placeholder="tapbridge://pair?v=2&ip=192.168.1.25&port=5050&..."
                  placeholderTextColor={colors.textSecondary}
                />
              </View>
            ) : (
              <View style={styles.fieldsWrap}>
                <View style={styles.row}>
                  <View style={[styles.fieldGroup, { flex: 2 }]}>
                    <Text style={styles.label}>PC IP Address</Text>
                    <TextInput
                      style={styles.input}
                      autoCapitalize="none"
                      value={ip}
                      onChangeText={setIp}
                      placeholder="192.168.1.25"
                      placeholderTextColor={colors.textSecondary}
                    />
                  </View>
                  <View style={[styles.fieldGroup, { flex: 1 }]}>
                    <Text style={styles.label}>Port</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="number-pad"
                      value={port}
                      onChangeText={setPort}
                      placeholder="5050"
                      placeholderTextColor={colors.textSecondary}
                    />
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>PC Name</Text>
                  <TextInput
                    style={styles.input}
                    value={pcName}
                    onChangeText={setPcName}
                    placeholder="My Workstation"
                    placeholderTextColor={colors.textSecondary}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>PC ID</Text>
                  <TextInput
                    style={styles.input}
                    autoCapitalize="none"
                    value={pcId}
                    onChangeText={setPcId}
                    placeholder="pc-..."
                    placeholderTextColor={colors.textSecondary}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>SPKI SHA-256 Pin (Base64)</Text>
                  <TextInput
                    style={styles.input}
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={spkiPin}
                    onChangeText={setSpkiPin}
                    placeholder="44-char base64 SHA-256 pin (spki-sha256)"
                    placeholderTextColor={colors.textSecondary}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>TLS Certificate SHA-256 Fingerprint</Text>
                  <TextInput
                    style={styles.input}
                    autoCapitalize="characters"
                    value={fingerprint}
                    onChangeText={setFingerprint}
                    placeholder="AA:BB:CC:..."
                    placeholderTextColor={colors.textSecondary}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Session ID</Text>
                  <TextInput
                    style={styles.input}
                    autoCapitalize="none"
                    value={sessionId}
                    onChangeText={setSessionId}
                    placeholder="Session ID from PC Desktop"
                    placeholderTextColor={colors.textSecondary}
                  />
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>One-Time Challenge</Text>
                  <TextInput
                    style={styles.input}
                    autoCapitalize="none"
                    value={challenge}
                    onChangeText={setChallenge}
                    placeholder="Temporary pairing challenge"
                    placeholderTextColor={colors.textSecondary}
                  />
                </View>

                <View style={styles.switchRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.label}>Encrypted TLS (wss://)</Text>
                    <Text style={styles.hint}>
                      {isInsecureDevWsAllowed()
                        ? 'Disable only if the PC explicitly enabled Unencrypted Dev WS mode.'
                        : 'Required in production builds.'}
                    </Text>
                  </View>
                  <Switch
                    value={useTls}
                    disabled={!isInsecureDevWsAllowed()}
                    onValueChange={(next) => {
                      if (!next && !isInsecureDevWsAllowed()) return;
                      setUseTls(next);
                    }}
                  />
                </View>
              </View>
            )}

            {error && (
              <View style={styles.errorBanner}>
                <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}
          </ScrollView>

          <View style={styles.actions}>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={handleSubmit}>
              <Text style={styles.primaryBtnText}>Request Pairing</Text>
            </Pressable>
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
      backgroundColor: 'rgba(6, 10, 18, 0.78)',
      justifyContent: 'center',
      padding: spacing.md
    },
    card: {
      maxHeight: '88%',
      borderRadius: radius.xl,
      padding: spacing.lg,
      borderWidth: 1,
      borderColor: colors.outline,
      gap: spacing.md
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between'
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs
    },
    title: {
      ...typography.title,
      color: colors.textPrimary
    },
    subtitle: {
      ...typography.caption,
      color: colors.textSecondary,
      lineHeight: 16
    },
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
    modeTabs: {
      flexDirection: 'row',
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass,
      padding: 4,
      gap: 4
    },
    modeTab: {
      flex: 1,
      paddingVertical: spacing.xs,
      borderRadius: radius.sm,
      alignItems: 'center'
    },
    modeTabActive: {
      backgroundColor: colors.accent
    },
    modeTabText: {
      ...typography.label,
      color: colors.textSecondary
    },
    modeTabTextActive: {
      color: colors.onAccent
    },
    scroll: {
      flexGrow: 0
    },
    scrollContent: {
      gap: spacing.sm,
      paddingBottom: spacing.xs
    },
    fieldsWrap: {
      gap: spacing.sm
    },
    row: {
      flexDirection: 'row',
      gap: spacing.sm
    },
    fieldGroup: {
      gap: 4
    },
    label: {
      ...typography.label,
      color: colors.textSecondary
    },
    hint: {
      ...typography.caption,
      color: colors.textSecondary
    },
    input: {
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass,
      color: colors.textPrimary,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
      ...typography.body
    },
    multilineInput: {
      minHeight: 96,
      textAlignVertical: 'top'
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingTop: spacing.xs
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      padding: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.danger,
      backgroundColor: 'rgba(255, 107, 107, 0.12)'
    },
    errorText: {
      ...typography.caption,
      color: colors.danger,
      flex: 1
    },
    actions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm
    },
    primaryBtn: {
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.lg,
      borderRadius: radius.md,
      backgroundColor: colors.accent
    },
    primaryBtnText: {
      ...typography.label,
      color: colors.onAccent
    },
    secondaryBtn: {
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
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
