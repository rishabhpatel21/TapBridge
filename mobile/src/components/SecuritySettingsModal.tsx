import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { getPinningRuntimeSupport } from '../services/secureWebSocket';
import { SavedPcRecord } from '../types/pairing';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

type Props = {
  visible: boolean;
  pc: SavedPcRecord | null;
  isConnected: boolean;
  isRevoked: boolean;
  tlsPinMismatch?: boolean;
  onClose: () => void;
  onRepair: () => void;
  onRename: (pcId: string, name: string) => Promise<void>;
  onForget: (pcId: string) => Promise<void>;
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
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [confirmForget, setConfirmForget] = useState(false);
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

  const handleClose = () => {
    setEditingName(false);
    setConfirmForget(false);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      <View style={styles.backdrop}>
        <LinearGradient colors={[colors.panel, colors.bgElevated]} style={styles.card}>
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Ionicons name="shield-checkmark-outline" size={20} color={colors.accent} />
              <Text style={styles.title}>Security & Pairing</Text>
            </View>
            <Pressable onPress={handleClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={colors.textPrimary} />
            </Pressable>
          </View>

          {!pc ? (
            <View style={styles.emptyBox}>
              <Ionicons name="laptop-outline" size={32} color={colors.textSecondary} />
              <Text style={styles.emptyTitle}>No PC Paired Yet</Text>
              <Text style={styles.emptyText}>
                Scan a pairing QR code on TapBridge Desktop to establish an authenticated trust
                relationship.
              </Text>
              <Pressable
                style={styles.primaryBtn}
                onPress={() => {
                  handleClose();
                  onRepair();
                }}
              >
                <Text style={styles.primaryBtnText}>Scan Pairing QR</Text>
              </Pressable>
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.body}>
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

                {editingName && (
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
                )}

                <View style={styles.divider} />

                <View style={styles.infoRow}>
                  <Text style={styles.label}>Endpoint & Transport</Text>
                  <Text style={styles.value}>
                    {pc.useTls ? 'wss://' : 'ws://'}
                    {pc.ip}:{pc.port}
                  </Text>
                  <View style={styles.badgeRow}>
                    <View
                      style={[
                        styles.badge,
                        { borderColor: pc.useTls ? colors.success : colors.warning }
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          { color: pc.useTls ? colors.success : colors.warning }
                        ]}
                      >
                        {pc.useTls ? 'Encrypted TLS' : 'Unencrypted Dev WS'}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.badge,
                        {
                          borderColor: isConnected
                            ? colors.success
                            : isRevoked
                              ? colors.danger
                              : colors.outline
                        }
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          {
                            color: isConnected
                              ? colors.success
                              : isRevoked
                                ? colors.danger
                                : colors.textSecondary
                          }
                        ]}
                      >
                        {isRevoked
                          ? 'Revoked by PC'
                          : isConnected
                            ? 'Authenticated'
                            : 'Disconnected'}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.divider} />

                <View style={styles.infoRow}>
                  <Text style={styles.label}>PC Identity &amp; Pin Format</Text>
                  <Text style={styles.mono}>
                    {pc.pcId} · {pc.pinFormat || 'spki-sha256'}
                  </Text>
                </View>

                <View style={styles.divider} />

                <View style={styles.infoRow}>
                  <Text style={styles.label}>Trusted SPKI Pin (SHA-256 Base64)</Text>
                  <Text style={styles.mono}>{pc.spkiPin || 'Missing (re-pair required)'}</Text>
                </View>

                <View style={styles.divider} />

                <View style={styles.infoRow}>
                  <Text style={styles.label}>Certificate DER Fingerprint</Text>
                  <Text style={styles.mono}>{pc.certFingerprint}</Text>
                </View>

                <View style={styles.divider} />

                <View style={styles.infoRow}>
                  <Text style={styles.label}>TLS Pinning Status &amp; Last Verified</Text>
                  <Text style={styles.value}>{tlsVerificationStatus}</Text>
                  <Text style={styles.hint}>Last identity verification: {lastVerifiedLabel}</Text>
                </View>

                <View style={styles.divider} />

                <View style={styles.infoRow}>
                  <Text style={styles.label}>Device ID</Text>
                  <Text style={styles.mono}>{pc.deviceId}</Text>
                </View>

                <View style={styles.divider} />

                <View style={styles.infoRow}>
                  <Text style={styles.label}>Device Credential Status</Text>
                  <Text style={styles.value}>
                    Stored securely in OS SecureStore (v{pc.credentialVersion})
                  </Text>
                  <Text style={styles.hint}>
                    Credentials are never displayed, exported, or stored in plain AsyncStorage.
                  </Text>
                </View>
              </View>

              <View style={styles.actionStack}>
                <Pressable
                  style={styles.primaryBtn}
                  onPress={() => {
                    handleClose();
                    onRepair();
                  }}
                >
                  <Text style={styles.primaryBtnText}>Re-pair with New QR</Text>
                </Pressable>

                {!confirmForget ? (
                  <Pressable style={styles.dangerOutlineBtn} onPress={() => setConfirmForget(true)}>
                    <Text style={styles.dangerBtnText}>Forget PC (Remove Local Credential)</Text>
                  </Pressable>
                ) : (
                  <View style={styles.confirmBox}>
                    <Text style={styles.confirmText}>
                      This removes TapBridge&apos;s local SecureStore credential on this phone only.
                      To permanently revoke access on your PC, also revoke this device in TapBridge
                      Desktop → Devices.
                    </Text>
                    <View style={styles.confirmActions}>
                      <Pressable style={styles.smallBtn} onPress={() => setConfirmForget(false)}>
                        <Text style={styles.smallBtnText}>Cancel</Text>
                      </Pressable>
                      <Pressable
                        style={styles.dangerSolidBtn}
                        onPress={() => {
                          void onForget(pc.pcId).then(handleClose);
                        }}
                      >
                        <Text style={styles.dangerSolidText}>Confirm Forget PC</Text>
                      </Pressable>
                    </View>
                  </View>
                )}
              </View>
            </ScrollView>
          )}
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
    body: {
      gap: spacing.md
    },
    infoCard: {
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass,
      padding: spacing.md,
      gap: spacing.sm
    },
    infoRow: {
      gap: 4
    },
    infoRowBetween: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm
    },
    label: {
      ...typography.caption,
      color: colors.textSecondary,
      textTransform: 'uppercase'
    },
    valueStrong: {
      ...typography.subtitle,
      color: colors.textPrimary
    },
    value: {
      ...typography.body,
      color: colors.textPrimary
    },
    mono: {
      ...typography.caption,
      color: colors.textPrimary,
      fontFamily: 'monospace'
    },
    hint: {
      ...typography.caption,
      color: colors.textSecondary
    },
    divider: {
      height: 1,
      backgroundColor: colors.outline
    },
    badgeRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      marginTop: 4
    },
    badge: {
      borderWidth: 1,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: 3
    },
    badgeText: {
      ...typography.caption
    },
    renameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs
    },
    input: {
      flex: 1,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.bgElevated,
      color: colors.textPrimary,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      ...typography.body
    },
    actionStack: {
      gap: spacing.sm
    },
    primaryBtn: {
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.lg,
      borderRadius: radius.md,
      backgroundColor: colors.accent,
      alignItems: 'center'
    },
    primaryBtnText: {
      ...typography.label,
      color: '#06141a'
    },
    dangerOutlineBtn: {
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.lg,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.danger,
      alignItems: 'center'
    },
    dangerBtnText: {
      ...typography.label,
      color: colors.danger
    },
    confirmBox: {
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.danger,
      backgroundColor: 'rgba(255, 107, 107, 0.1)',
      gap: spacing.sm
    },
    confirmText: {
      ...typography.caption,
      color: colors.textPrimary,
      lineHeight: 17
    },
    confirmActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm
    },
    dangerSolidBtn: {
      paddingVertical: spacing.xs,
      paddingHorizontal: spacing.md,
      borderRadius: radius.sm,
      backgroundColor: colors.danger
    },
    dangerSolidText: {
      ...typography.label,
      color: '#ffffff'
    },
    smallBtn: {
      paddingVertical: spacing.xs,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.bgElevated
    },
    smallBtnText: {
      ...typography.caption,
      color: colors.textPrimary
    },
    smallPrimaryBtn: {
      paddingVertical: spacing.xs,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.sm,
      backgroundColor: colors.accent
    },
    smallPrimaryBtnText: {
      ...typography.caption,
      color: '#06141a'
    },
    emptyBox: {
      alignItems: 'center',
      paddingVertical: spacing.lg,
      gap: spacing.sm
    },
    emptyTitle: {
      ...typography.subtitle,
      color: colors.textPrimary
    },
    emptyText: {
      ...typography.body,
      color: colors.textSecondary,
      textAlign: 'center'
    }
  });
