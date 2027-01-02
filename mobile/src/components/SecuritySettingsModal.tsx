import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScreenColumn } from './ScreenColumn';
import { Ionicons } from '@expo/vector-icons';
import { getPinningRuntimeSupport } from '../services/secureWebSocket';
import { formatFingerprint } from '../services/fingerprint';
import { SavedPcRecord } from '../types/pairing';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { fontFamily, typography } from '../theme/typography';

type Props = {
  visible: boolean;
  pc: SavedPcRecord | null;
  isConnected: boolean;
  isRevoked: boolean;
  tlsPinMismatch?: boolean;
  onClose: () => void;
  onRepair: () => void;
  onRename: (pcId: string, name: string) => Promise<void>;
  onForget: (pcId: string) => Promise<boolean>;
};

export const SecuritySettingsModal = ({
  visible,
  pc,
  isConnected,
  isRevoked,
  tlsPinMismatch = false,
  onClose,
  onRepair,
  onRename,
  onForget
}: Props) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [confirmForget, setConfirmForget] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const pinningSupport = useMemo(() => getPinningRuntimeSupport(), []);

  const lastVerifiedLabel = pc?.lastVerifiedAt
    ? new Date(pc.lastVerifiedAt).toLocaleString()
    : pc?.useTls
      ? 'Not yet verified'
      : 'Unencrypted dev WS';

  const tlsVerificationStatus = !pc?.useTls
    ? 'Unencrypted Dev WS (ws://)'
    : !pc.spkiPin
      ? 'Legacy v2 entry — Re-pair required'
      : tlsPinMismatch
        ? 'Blocked — SPKI Pin Mismatch'
        : isRevoked
          ? 'Revoked by PC — Re-pair required'
          : !pinningSupport.supported
            ? pinningSupport.isExpoGo
              ? 'Blocked in Expo Go (Dev Build required)'
              : 'Native pinning module unavailable'
            : isConnected && pc.lastVerifiedAt
              ? 'Native TLS SPKI Pinning Active (Verified)'
              : isConnected
                ? 'Native TLS SPKI Pinning Active'
                : pc.lastVerifiedAt
                  ? 'Native TLS SPKI Pinning Configured (Disconnected)'
                  : 'Not yet verified (Disconnected)';

  const isSecure =
    !!pc?.useTls && !!pc.spkiPin && !tlsPinMismatch && !isRevoked && pinningSupport.supported;
  const headline = isSecure ? 'Secure connection' : 'Connection not secure';
  const subline = isSecure
    ? 'Encrypted and pinned to this PC. No cloud involved.'
    : tlsVerificationStatus;
  const fingerprintLabel = formatFingerprint(pc?.certFingerprint);
  const pairedLabel = pc ? new Date(pc.pairedAt).toLocaleDateString() : '';

  const handleClose = () => {
    setShowAdvanced(false);
    setEditingName(false);
    setConfirmForget(false);
    onClose();
  };

  const repair = () => {
    handleClose();
    onRepair();
  };

  const summaryRows = pc
    ? [
        ['Endpoint', `${pc.ip}:${pc.port}`],
        ['Transport', pc.useTls ? 'Pinned TLS (wss)' : 'Unencrypted dev (ws)'],
        ['Paired', pairedLabel],
        ['Status', isRevoked ? 'Revoked by PC' : isConnected ? 'Authenticated' : 'Disconnected']
      ]
    : [];

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleClose}>
      <View
        style={[
          styles.screen,
          { paddingTop: insets.top + spacing.sm, paddingBottom: insets.bottom }
        ]}
      >
        <ScreenColumn>
          <View style={styles.header}>
            <Pressable onPress={handleClose} style={styles.backBtn} accessibilityLabel="Back">
              <Ionicons name="chevron-back" size={20} color={colors.textPrimary} />
            </Pressable>
            <Text style={styles.title}>Security</Text>
          </View>

          {!pc ? (
            <View style={styles.emptyBox}>
              <Ionicons name="laptop-outline" size={32} color={colors.textSecondary} />
              <Text style={styles.emptyTitle}>No PC paired yet</Text>
              <Text style={styles.emptyText}>
                Scan the pairing QR code in TapBridge Desktop to set up an authenticated, encrypted
                link.
              </Text>
              <Pressable style={styles.primaryBtn} onPress={repair}>
                <Text style={styles.primaryBtnText}>Scan pairing QR</Text>
              </Pressable>
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.body}>
              <View style={[styles.badgeTile, !isSecure && styles.badgeTileWarn]}>
                <Ionicons
                  name={isSecure ? 'checkmark' : 'alert'}
                  size={44}
                  color={isSecure ? colors.onAccent : colors.danger}
                />
              </View>
              <Text style={styles.headline}>{headline}</Text>
              <Text style={styles.subline}>{subline}</Text>
              <View style={styles.fingerprintPill}>
                <Text style={styles.fingerprintText}>{fingerprintLabel}</Text>
              </View>

              <View style={styles.infoCard}>
                {summaryRows.map(([label, value], index) => (
                  <View
                    key={label}
                    style={[styles.summaryRow, index > 0 && styles.summaryRowBorder]}
                  >
                    <Text style={styles.label}>{label}</Text>
                    <Text style={styles.valueStrong}>{value}</Text>
                  </View>
                ))}
              </View>

              <Pressable style={styles.outlineBtn} onPress={repair}>
                <Text style={styles.outlineBtnText}>Re-pair this PC</Text>
              </Pressable>

              <Pressable onPress={() => setShowAdvanced((v) => !v)} style={styles.advancedToggle}>
                <Text style={styles.advancedText}>
                  {showAdvanced ? 'Hide details' : 'Advanced details'}
                </Text>
                <Ionicons
                  name={showAdvanced ? 'chevron-up' : 'chevron-down'}
                  size={14}
                  color={colors.textSecondary}
                />
              </Pressable>

              {showAdvanced ? (
                <View style={styles.infoCard}>
                  <View style={styles.infoRowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.label}>Paired PC</Text>
                      <Text style={styles.valueStrong}>{pc.pcName}</Text>
                    </View>
                    <Pressable
                      style={styles.smallBtn}
                      onPress={() => {
                        setNameDraft(pc.pcName);
                        setEditingName((v) => !v);
                      }}
                    >
                      <Text style={styles.smallBtnText}>Rename</Text>
                    </Pressable>
                  </View>
                  {editingName ? (
                    <View style={styles.renameRow}>
                      <TextInput
                        style={styles.input}
                        value={nameDraft}
                        onChangeText={setNameDraft}
                        placeholder="PC display name"
                        placeholderTextColor={colors.textSecondary}
                      />
                      <Pressable
                        style={styles.smallPrimaryBtn}
                        onPress={() => {
                          void onRename(pc.pcId, nameDraft);
                          setEditingName(false);
                        }}
                      >
                        <Text style={styles.smallPrimaryBtnText}>Save</Text>
                      </Pressable>
                    </View>
                  ) : null}

                  {[
                    [
                      'PC identity and pin format',
                      `${pc.pcId} · ${pc.pinFormat || 'spki-sha256'}`,
                      true
                    ],
                    [
                      'Trusted SPKI pin (SHA-256, Base64)',
                      pc.spkiPin || 'Missing (re-pair required)',
                      true
                    ],
                    ['Certificate DER fingerprint', pc.certFingerprint, true],
                    ['TLS pinning status', tlsVerificationStatus, false],
                    ['Last identity verification', lastVerifiedLabel, false],
                    ['Device ID', pc.deviceId, true],
                    [
                      'Device credential',
                      `Stored in OS SecureStore (v${pc.credentialVersion}). Never shown, exported or kept in AsyncStorage.`,
                      false
                    ]
                  ].map(([label, value, mono]) => (
                    <View
                      key={label as string}
                      style={[styles.summaryRowStack, styles.summaryRowBorder]}
                    >
                      <Text style={styles.label}>{label as string}</Text>
                      <Text style={mono ? styles.mono : styles.value}>{value as string}</Text>
                    </View>
                  ))}
                </View>
              ) : null}

              {!confirmForget ? (
                <Pressable style={styles.forgetBtn} onPress={() => setConfirmForget(true)}>
                  <Text style={styles.forgetText}>Forget this PC</Text>
                </Pressable>
              ) : (
                <View style={styles.confirmBox}>
                  <Text style={styles.confirmText}>
                    This removes TapBridge's local credential on this phone only. To revoke access
                    on your PC, also revoke this device in TapBridge Desktop under Devices.
                  </Text>
                  <View style={styles.confirmActions}>
                    <Pressable style={styles.smallBtn} onPress={() => setConfirmForget(false)}>
                      <Text style={styles.smallBtnText}>Cancel</Text>
                    </Pressable>
                    <Pressable
                      style={styles.dangerSolidBtn}
                      onPress={() => {
                        void onForget(pc.pcId).then((removed) => {
                          if (removed) handleClose();
                        });
                      }}
                    >
                      <Text style={styles.dangerSolidText}>Confirm forget</Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </ScrollView>
          )}
        </ScreenColumn>
      </View>
    </Modal>
  );
};

import { neuRaisedStyle, neuInsetStyle } from '../theme/shadow';
const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.md
    },
    backBtn: {
      height: 40,
      width: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      ...neuRaisedStyle(colors)
    },
    title: { ...typography.title, color: colors.textPrimary },
    body: {
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.xl,
      gap: spacing.sm
    },
    badgeTile: {
      height: 100,
      width: 100,
      borderRadius: 30,
      marginTop: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent
    },
    badgeTileWarn: {
      backgroundColor: colors.glassStrong,
      borderWidth: 1,
      borderColor: colors.danger
    },
    headline: { ...typography.display, color: colors.textPrimary, marginTop: spacing.sm },
    subline: {
      ...typography.body,
      color: colors.textSecondary,
      textAlign: 'center',
      paddingHorizontal: spacing.md
    },
    fingerprintPill: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: radius.pill,
      backgroundColor: colors.glassStrong,
      marginBottom: spacing.sm
    },
    fingerprintText: { fontFamily: fontFamily.mono, fontSize: 12, color: colors.accentStrong },
    infoCard: {
      alignSelf: 'stretch',
      borderRadius: radius.lg,
      ...neuRaisedStyle(colors),
      paddingHorizontal: spacing.md
    },
    summaryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.sm
    },
    summaryRowStack: { paddingVertical: spacing.sm, gap: 2 },
    summaryRowBorder: { borderTopWidth: 1, borderTopColor: colors.outline },
    infoRowBetween: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.sm
    },
    label: { ...typography.label, color: colors.textSecondary },
    value: { ...typography.body, color: colors.textPrimary },
    valueStrong: { ...typography.subtitle, color: colors.textPrimary },
    mono: { fontFamily: fontFamily.mono, fontSize: 12, color: colors.textPrimary },
    outlineBtn: {
      alignSelf: 'stretch',
      alignItems: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.outlineStrong,
      marginTop: spacing.sm
    },
    outlineBtnText: { ...typography.subtitle, color: colors.textPrimary },
    advancedToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: spacing.xs
    },
    advancedText: { ...typography.label, color: colors.textSecondary },
    forgetBtn: { paddingVertical: spacing.sm },
    forgetText: { ...typography.subtitle, color: colors.danger },
    primaryBtn: {
      alignSelf: 'stretch',
      alignItems: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.pill,
      backgroundColor: colors.accent
    },
    primaryBtnText: { ...typography.subtitle, color: colors.onAccent },
    emptyBox: { alignItems: 'center', gap: spacing.sm, padding: spacing.lg },
    emptyTitle: { ...typography.subtitle, color: colors.textPrimary },
    emptyText: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
    renameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingBottom: spacing.sm
    },
    input: {
      ...typography.body,
      flex: 1,
      color: colors.textPrimary,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.outlineStrong,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs
    },
    smallBtn: {
      paddingVertical: spacing.xs,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.outline
    },
    smallBtnText: { ...typography.label, color: colors.textPrimary },
    smallPrimaryBtn: {
      paddingVertical: spacing.xs,
      paddingHorizontal: spacing.md,
      borderRadius: radius.pill,
      backgroundColor: colors.accent
    },
    smallPrimaryBtnText: { ...typography.label, color: colors.onAccent },
    confirmBox: {
      alignSelf: 'stretch',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.danger
    },
    confirmText: { ...typography.body, color: colors.textPrimary },
    confirmActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
    dangerSolidBtn: {
      paddingVertical: spacing.xs,
      paddingHorizontal: spacing.md,
      borderRadius: radius.pill,
      backgroundColor: colors.danger
    },
    dangerSolidText: { ...typography.label, color: '#ffffff' }
  });
