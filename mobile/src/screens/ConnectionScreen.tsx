import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import { RootStackParamList } from '../../App';
import { ManualPairModal } from '../components/ManualPairModal';
import { PairingHelpSheet } from '../components/PairingHelpSheet';
import { PairingProgressModal } from '../components/PairingProgressModal';
import { QrScannerModal } from '../components/QrScannerModal';
import { SecuritySettingsModal } from '../components/SecuritySettingsModal';
import { WelcomeHero } from '../components/WelcomeHero';
import { StatusPill } from '../components/StatusPill';
import { useConnectionContext } from '../state/ConnectionContext';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { fontFamily, typography } from '../theme/typography';
import { formatPairedAt } from '../services/relativeTime';
import { LANDSCAPE_CONTENT_MAX_WIDTH } from '../services/screenLayout';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { PairingQrPayload, SavedPcRecord } from '../types/pairing';

type NavProp = NativeStackNavigationProp<RootStackParamList, 'Connection'>;

export default function ConnectionScreen() {
  const navigation = useNavigation<NavProp>();
  const {
    status,
    connectionPhase,
    error,
    tlsErrorCode,
    pinningSupport,
    savedPcs,
    activePc,
    legacyMigration,
    isRevoked,
    pairingStep,
    pairingMessage,
    pairingTargetName,
    connect,
    connectToPc,
    disconnect,
    pairNewPc,
    cancelPairing,
    dismissPairing,
    forgetPc,
    renamePc,
    dismissLegacyNotice
  } = useConnectionContext();

  const { colors, scheme, toggleTheme } = useTheme();
  const { landscape, insetLeft, insetRight } = useScreenLayout();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const fade = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(14)).current;

  const [scannerOpen, setScannerOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [securityTarget, setSecurityTarget] = useState<SavedPcRecord | null>(null);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fade, {
        toValue: 1,
        duration: 420,
        useNativeDriver: true
      }),
      Animated.timing(lift, {
        toValue: 0,
        duration: 420,
        useNativeDriver: true
      })
    ]).start();
  }, [fade, lift]);

  const startPairing = (payload: PairingQrPayload) => {
    setScannerOpen(false);
    setManualOpen(false);
    void pairNewPc(payload);
  };

  const pillLabel =
    connectionPhase === 'authenticated'
      ? 'Authenticated'
      : connectionPhase === 'revoked'
        ? 'Revoked'
        : connectionPhase === 'security_error'
          ? 'Security Error'
          : connectionPhase === 'reconnecting'
            ? 'Reconnecting'
            : connectionPhase === 'verifying_identity' || connectionPhase === 'authenticating'
              ? 'Authenticating'
              : status;

  const isFirstRun = savedPcs.length === 0 && !activePc;

  return (
    <LinearGradient colors={[colors.bg, colors.bgElevated]} style={styles.screen}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          landscape && {
            paddingTop: spacing.lg,
            paddingLeft: spacing.md + insetLeft,
            paddingRight: spacing.md + insetRight
          }
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View
          style={[
            styles.container,
            landscape && styles.containerLandscape,
            { opacity: fade, transform: [{ translateY: lift }] }
          ]}
        >
          {!isFirstRun && (
            <View style={styles.topBar}>
              <View style={styles.brandRow}>
                <View style={styles.brandMark}>
                  <Ionicons name="hardware-chip-outline" size={20} color={colors.onAccent} />
                </View>
                <View>
                  <Text style={styles.brandTitle}>TapBridge</Text>
                  <Text style={styles.brandSub}>Authenticated Device Remote</Text>
                </View>
              </View>
              <View style={styles.topRight}>
                <StatusPill status={status} label={pillLabel} />
                <Pressable onPress={toggleTheme} style={styles.themeToggle}>
                  <Ionicons
                    name={scheme === 'dark' ? 'sunny-outline' : 'moon-outline'}
                    size={18}
                    color={colors.textPrimary}
                  />
                </Pressable>
              </View>
            </View>
          )}

          {legacyMigration.migrated && (
            <View style={styles.noticeCard}>
              <View style={styles.noticeHeader}>
                <Ionicons name="information-circle-outline" size={18} color={colors.warning} />
                <Text style={styles.noticeTitle}>Security Upgrade Required</Text>
              </View>
              <Text style={styles.noticeBody}>
                TapBridge now requires per-device pairing, challenge-response authentication, and
                OS-protected credentials. Legacy token settings
                {legacyMigration.legacyHost ? ` (${legacyMigration.legacyHost})` : ''} were removed.
                Scan the QR code in TapBridge Desktop to pair securely.
              </Text>
              <Pressable style={styles.noticeBtn} onPress={dismissLegacyNotice}>
                <Text style={styles.noticeBtnText}>Got it</Text>
              </Pressable>
            </View>
          )}

          {!pinningSupport.supported && (
            <View style={styles.noticeCard}>
              <View style={styles.noticeHeader}>
                <Ionicons name="shield-outline" size={18} color={colors.warning} />
                <Text style={styles.noticeTitle}>
                  {pinningSupport.isExpoGo
                    ? 'Expo Go Cannot Verify Native TLS Pins'
                    : 'Native TLS Module Unavailable'}
                </Text>
              </View>
              <Text style={styles.noticeBody}>
                {pinningSupport.reason} Encrypted wss:// connections fail closed rather than falling
                back to unpinned JS WebSockets.
              </Text>
            </View>
          )}

          {(isRevoked || error) && (
            <View style={styles.errorCard}>
              <View style={styles.noticeHeader}>
                <Ionicons name="shield-outline" size={18} color={colors.danger} />
                <Text style={[styles.noticeTitle, { color: colors.danger }]}>
                  {isRevoked
                    ? 'Device Access Revoked'
                    : tlsErrorCode === 'CERTIFICATE_PIN_MISMATCH'
                      ? 'PC Security Identity Changed'
                      : 'Connection Security Notice'}
                </Text>
              </View>
              <Text style={styles.noticeBody}>
                {isRevoked
                  ? 'Access was revoked by the PC owner. Pair this device again with a new QR code to reconnect.'
                  : tlsErrorCode === 'CERTIFICATE_PIN_MISMATCH'
                    ? 'PC security identity has changed. Connection blocked. If you reinstalled or rotated keys on your PC, verify and re-pair with a fresh QR code.'
                    : error}
              </Text>
              <View style={styles.errorActions}>
                <Pressable style={styles.smallAccentBtn} onPress={() => setScannerOpen(true)}>
                  <Text style={styles.smallAccentBtnText}>
                    {tlsErrorCode === 'CERTIFICATE_PIN_MISMATCH'
                      ? 'Re-pair with New QR'
                      : 'Scan New QR'}
                  </Text>
                </Pressable>
                {activePc && !isRevoked && tlsErrorCode !== 'CERTIFICATE_PIN_MISMATCH' && (
                  <Pressable style={styles.smallGhostBtn} onPress={connect}>
                    <Text style={styles.smallGhostBtnText}>Retry</Text>
                  </Pressable>
                )}
              </View>
            </View>
          )}

          {isFirstRun ? (
            <WelcomeHero onPair={() => setScannerOpen(true)} onHelp={() => setHelpOpen(true)} />
          ) : (
            <LinearGradient colors={[colors.panel, colors.glass]} style={styles.heroCard}>
              <View style={styles.heroTop}>
                <View style={styles.heroIcon}>
                  <Ionicons name="qr-code-outline" size={26} color={colors.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.heroTitle}>Pair with a PC</Text>
                  <Text style={styles.heroSub}>
                    Scan the temporary QR code in TapBridge Desktop, verify its certificate
                    fingerprint, and approve on your PC.
                  </Text>
                </View>
              </View>

              <View style={styles.heroButtons}>
                <Pressable style={styles.primaryBtn} onPress={() => setScannerOpen(true)}>
                  <Ionicons name="scan-outline" size={18} color={colors.onAccent} />
                  <Text style={styles.primaryBtnText}>Scan Pairing QR</Text>
                </Pressable>
                <Pressable style={styles.secondaryBtn} onPress={() => setManualOpen(true)}>
                  <Ionicons name="keypad-outline" size={18} color={colors.textPrimary} />
                  <Text style={styles.secondaryBtnText}>Manual Pair</Text>
                </Pressable>
              </View>
            </LinearGradient>
          )}

          {activePc && status === 'connected' && (
            <Pressable
              style={styles.launcherBanner}
              onPress={() => navigation.navigate('Launcher')}
            >
              <View style={styles.launcherBannerLeft}>
                <View style={styles.onlineDot} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.launcherBannerTitle}>
                    Authenticated with {activePc.pcName}
                  </Text>
                  <Text style={styles.launcherBannerSub}>
                    Tap to open your PC Launcher Grid ({activePc.useTls ? 'TLS' : 'Dev WS'})
                  </Text>
                </View>
              </View>
              <Ionicons name="arrow-forward-circle" size={26} color={colors.accent} />
            </Pressable>
          )}

          {!isFirstRun && (
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Paired PCs ({savedPcs.length})</Text>
              {activePc && status === 'connected' && (
                <Pressable onPress={() => navigation.navigate('Launcher')}>
                  <Text style={styles.sectionLink}>Open Launcher →</Text>
                </Pressable>
              )}
            </View>
          )}

          {savedPcs.length === 0 ? (
            isFirstRun ? null : (
              <View style={styles.emptyCard}>
                <Ionicons name="laptop-outline" size={32} color={colors.textSecondary} />
                <Text style={styles.emptyTitle}>No paired PCs yet</Text>
                <Text style={styles.emptyBody}>
                  Open TapBridge Desktop on your computer, click Pair New Device, and scan the QR
                  code with your phone.
                </Text>
              </View>
            )
          ) : (
            <View style={styles.pcList}>
              {savedPcs.map((pc) => {
                const isActive = activePc?.pcId === pc.pcId;
                const isPcConnected = isActive && status === 'connected';
                const isPcConnecting = isActive && status === 'connecting';

                return (
                  <View key={pc.pcId} style={[styles.pcCard, isActive && styles.pcCardActive]}>
                    <View style={styles.pcCardTop}>
                      <View style={styles.pcIconWrap}>
                        <Ionicons
                          name="desktop-outline"
                          size={22}
                          color={isPcConnected ? colors.accent : colors.textSecondary}
                        />
                      </View>
                      <View style={styles.pcMeta}>
                        <Text style={styles.pcName} numberOfLines={1}>
                          {pc.pcName}
                        </Text>
                        <Text style={styles.pcEndpoint} numberOfLines={1}>
                          {pc.useTls ? 'wss://' : 'ws://'}
                          {pc.ip}:{pc.port}
                        </Text>
                        <Text style={styles.pcSub} numberOfLines={1}>
                          Last connected: {formatPairedAt(pc.lastConnectedAt)}
                        </Text>
                      </View>
                      <Pressable style={styles.infoIconBtn} onPress={() => setSecurityTarget(pc)}>
                        <Ionicons name="shield-checkmark-outline" size={18} color={colors.accent} />
                      </Pressable>
                    </View>

                    <View style={styles.pcCardBottom}>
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
                            {pc.useTls ? 'TLS' : 'DEV WS'}
                          </Text>
                        </View>
                        <Text style={styles.fpText}>
                          {pc.spkiPin ? `PIN ${pc.spkiPin.slice(0, 12)}…` : 'RE-PAIR REQ'}
                        </Text>
                      </View>

                      <View style={styles.pcActions}>
                        {isPcConnected ? (
                          <>
                            <Pressable style={styles.smallGhostBtn} onPress={disconnect}>
                              <Text style={styles.smallGhostBtnText}>Disconnect</Text>
                            </Pressable>
                            <Pressable
                              style={styles.smallAccentBtn}
                              onPress={() => navigation.navigate('Launcher')}
                            >
                              <Text style={styles.smallAccentBtnText}>Launcher</Text>
                            </Pressable>
                          </>
                        ) : (
                          <Pressable
                            style={styles.smallAccentBtn}
                            onPress={() => void connectToPc(pc.pcId)}
                          >
                            <Text style={styles.smallAccentBtnText}>
                              {isPcConnecting ? 'Connecting...' : 'Connect'}
                            </Text>
                          </Pressable>
                        )}
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </Animated.View>
      </ScrollView>

      <QrScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={startPairing}
        onManualFallback={() => setManualOpen(true)}
      />

      <PairingHelpSheet visible={helpOpen} onClose={() => setHelpOpen(false)} />
      <ManualPairModal
        visible={manualOpen}
        onClose={() => setManualOpen(false)}
        onSubmit={startPairing}
      />

      <PairingProgressModal
        visible={pairingStep !== 'idle'}
        step={pairingStep}
        pcName={pairingTargetName}
        message={pairingMessage}
        onCancel={cancelPairing}
        onDone={() => {
          const completed = pairingStep === 'completed';
          dismissPairing();
          if (completed) {
            navigation.navigate('Launcher');
          }
        }}
      />

      <SecuritySettingsModal
        visible={Boolean(securityTarget)}
        pc={
          securityTarget
            ? (savedPcs.find((item) => item.pcId === securityTarget.pcId) ?? securityTarget)
            : null
        }
        isConnected={
          Boolean(securityTarget) &&
          activePc?.pcId === securityTarget?.pcId &&
          status === 'connected'
        }
        isRevoked={Boolean(securityTarget) && activePc?.pcId === securityTarget?.pcId && isRevoked}
        tlsPinMismatch={
          Boolean(securityTarget) &&
          activePc?.pcId === securityTarget?.pcId &&
          tlsErrorCode === 'CERTIFICATE_PIN_MISMATCH'
        }
        onClose={() => setSecurityTarget(null)}
        onRepair={() => setScannerOpen(true)}
        onRename={renamePc}
        onForget={forgetPc}
      />
    </LinearGradient>
  );
}

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    screen: {
      flex: 1
    },
    scrollContent: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.xl + 10,
      paddingBottom: spacing.xxl
    },
    container: {
      gap: spacing.md
    },
    containerLandscape: {
      alignSelf: 'center',
      width: '100%',
      maxWidth: LANDSCAPE_CONTENT_MAX_WIDTH
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm
    },
    brandRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm
    },
    brandMark: {
      width: 38,
      height: 38,
      borderRadius: radius.md,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center'
    },
    brandTitle: {
      ...typography.title,
      color: colors.textPrimary
    },
    brandSub: {
      ...typography.caption,
      color: colors.textSecondary
    },
    topRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs
    },
    themeToggle: {
      height: 36,
      width: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.outlineStrong,
      backgroundColor: colors.glass
    },
    noticeCard: {
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.warning,
      backgroundColor: colors.glass,
      padding: spacing.md,
      gap: spacing.xs
    },
    errorCard: {
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.danger,
      backgroundColor: 'rgba(255, 107, 107, 0.1)',
      padding: spacing.md,
      gap: spacing.xs
    },
    noticeHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs
    },
    noticeTitle: {
      ...typography.label,
      color: colors.warning
    },
    noticeBody: {
      ...typography.caption,
      color: colors.textPrimary,
      lineHeight: 17
    },
    noticeBtn: {
      alignSelf: 'flex-start',
      marginTop: 4,
      paddingHorizontal: spacing.sm,
      paddingVertical: 5,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.warning
    },
    noticeBtnText: {
      ...typography.caption,
      color: colors.warning
    },
    errorActions: {
      flexDirection: 'row',
      gap: spacing.xs,
      marginTop: 4
    },
    heroCard: {
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.outline,
      padding: spacing.lg,
      gap: spacing.md
    },
    heroTop: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md
    },
    heroIcon: {
      width: 48,
      height: 48,
      borderRadius: radius.md,
      backgroundColor: colors.glassStrong,
      borderWidth: 1,
      borderColor: colors.outline,
      alignItems: 'center',
      justifyContent: 'center'
    },
    heroTitle: {
      ...typography.title,
      color: colors.textPrimary
    },
    heroSub: {
      ...typography.caption,
      color: colors.textSecondary,
      lineHeight: 17,
      marginTop: 2
    },
    heroButtons: {
      flexDirection: 'row',
      gap: spacing.sm
    },
    primaryBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      backgroundColor: colors.accent,
      borderRadius: radius.md,
      paddingVertical: spacing.sm + 2
    },
    primaryBtnText: {
      ...typography.label,
      color: colors.onAccent
    },
    secondaryBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass,
      paddingVertical: spacing.sm + 2
    },
    secondaryBtnText: {
      ...typography.label,
      color: colors.textPrimary
    },
    launcherBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.accent,
      backgroundColor: colors.glass,
      padding: spacing.md,
      gap: spacing.sm
    },
    launcherBannerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      flex: 1
    },
    onlineDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: colors.success
    },
    launcherBannerTitle: {
      ...typography.label,
      color: colors.textPrimary
    },
    launcherBannerSub: {
      ...typography.caption,
      color: colors.textSecondary
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.xs
    },
    sectionTitle: {
      ...typography.subtitle,
      color: colors.textPrimary
    },
    sectionLink: {
      ...typography.label,
      color: colors.accent
    },
    emptyCard: {
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass,
      padding: spacing.xl,
      alignItems: 'center',
      gap: spacing.xs
    },
    emptyTitle: {
      ...typography.subtitle,
      color: colors.textPrimary
    },
    emptyBody: {
      ...typography.caption,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 17
    },
    pcList: {
      gap: spacing.sm
    },
    pcCard: {
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.panel,
      padding: spacing.md,
      gap: spacing.sm
    },
    pcCardActive: {
      borderColor: colors.accent
    },
    pcCardTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm
    },
    pcIconWrap: {
      width: 42,
      height: 42,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass,
      alignItems: 'center',
      justifyContent: 'center'
    },
    pcMeta: {
      flex: 1,
      gap: 2
    },
    pcName: {
      ...typography.subtitle,
      color: colors.textPrimary
    },
    pcEndpoint: {
      ...typography.caption,
      color: colors.textSecondary
    },
    pcSub: {
      ...typography.caption,
      color: colors.textSecondary
    },
    infoIconBtn: {
      width: 34,
      height: 34,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass,
      alignItems: 'center',
      justifyContent: 'center'
    },
    pcCardBottom: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: colors.outline,
      paddingTop: spacing.xs
    },
    badgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      flex: 1
    },
    badge: {
      borderWidth: 1,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.xs + 2,
      paddingVertical: 2
    },
    badgeText: {
      ...typography.caption
    },
    fpText: {
      ...typography.caption,
      color: colors.textSecondary,
      fontFamily: fontFamily.mono
    },
    pcActions: {
      flexDirection: 'row',
      gap: spacing.xs
    },
    smallAccentBtn: {
      backgroundColor: colors.accent,
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
      borderRadius: radius.sm
    },
    smallAccentBtnText: {
      ...typography.caption,
      color: colors.onAccent,
      fontFamily: fontFamily.bold
    },
    smallGhostBtn: {
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass,
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
      borderRadius: radius.sm
    },
    smallGhostBtnText: {
      ...typography.caption,
      color: colors.textPrimary
    }
  });
