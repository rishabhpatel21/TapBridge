import React, { useEffect, useMemo, useState } from 'react';
import { Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { parsePairingQr } from '../services/qrParser';
import { PairingQrPayload } from '../types/pairing';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

type Props = {
  visible: boolean;
  onClose: () => void;
  onScanned: (payload: PairingQrPayload) => void;
  onManualFallback?: () => void;
};

export const QrScannerModal = ({ visible, onClose, onScanned, onManualFallback }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setScanned(false);
      setScanError(null);
      if (!permission?.granted && permission?.canAskAgain !== false) {
        void requestPermission();
      }
    }
  }, [visible, permission?.granted, permission?.canAskAgain, requestPermission]);

  const handleBarcodeScanned = ({ data }: { data: string }) => {
    if (scanned) return;
    setScanned(true);
    const parsed = parsePairingQr(data);
    if (!parsed.ok) {
      setScanError(parsed.message);
      return;
    }
    setScanError(null);
    onScanned(parsed.payload);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <LinearGradient colors={[colors.panel, colors.bgElevated]} style={styles.card}>
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Ionicons name="qr-code-outline" size={20} color={colors.accent} />
              <Text style={styles.title}>Scan PC Pairing QR</Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={colors.textPrimary} />
            </Pressable>
          </View>

          <Text style={styles.subtitle}>
            Point your camera at the temporary QR code displayed in TapBridge Desktop. No permanent
            credentials are embedded in the QR code.
          </Text>

          {permission?.granted ? (
            <View style={styles.cameraWrap}>
              <CameraView
                style={styles.camera}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={scanned ? undefined : handleBarcodeScanned}
              />
              <View pointerEvents="none" style={styles.scanFrameOverlay}>
                <View style={styles.scanCornerTL} />
                <View style={styles.scanCornerTR} />
                <View style={styles.scanCornerBL} />
                <View style={styles.scanCornerBR} />
              </View>
            </View>
          ) : (
            <View style={styles.permissionBox}>
              <Ionicons name="camera-outline" size={32} color={colors.textSecondary} />
              <Text style={styles.permissionTitle}>Camera permission required</Text>
              <Text style={styles.permissionText}>
                Grant camera access to scan the pairing QR code, or enter pairing details manually.
              </Text>
              <View style={styles.permissionActions}>
                <Pressable style={styles.primaryBtn} onPress={() => void requestPermission()}>
                  <Text style={styles.primaryBtnText}>Allow Camera</Text>
                </Pressable>
                {permission?.canAskAgain === false && (
                  <Pressable
                    style={styles.secondaryBtn}
                    onPress={() => void Linking.openSettings()}
                  >
                    <Text style={styles.secondaryBtnText}>Open Settings</Text>
                  </Pressable>
                )}
              </View>
            </View>
          )}

          {scanError && (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
              <Text style={styles.errorText}>{scanError}</Text>
            </View>
          )}

          <View style={styles.footerActions}>
            {scanned && (
              <Pressable
                style={styles.secondaryBtn}
                onPress={() => {
                  setScanError(null);
                  setScanned(false);
                }}
              >
                <Text style={styles.secondaryBtnText}>Scan Again</Text>
              </Pressable>
            )}
            {onManualFallback && (
              <Pressable
                style={styles.secondaryBtn}
                onPress={() => {
                  onClose();
                  onManualFallback();
                }}
              >
                <Text style={styles.secondaryBtnText}>Enter Pairing Details Manually</Text>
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
    cameraWrap: {
      height: 290,
      borderRadius: radius.lg,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: colors.outline,
      position: 'relative'
    },
    camera: {
      flex: 1
    },
    scanFrameOverlay: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      margin: 44
    },
    scanCornerTL: {
      position: 'absolute',
      top: 0,
      left: 0,
      width: 28,
      height: 28,
      borderTopWidth: 3,
      borderLeftWidth: 3,
      borderColor: colors.accent,
      borderTopLeftRadius: 8
    },
    scanCornerTR: {
      position: 'absolute',
      top: 0,
      right: 0,
      width: 28,
      height: 28,
      borderTopWidth: 3,
      borderRightWidth: 3,
      borderColor: colors.accent,
      borderTopRightRadius: 8
    },
    scanCornerBL: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      width: 28,
      height: 28,
      borderBottomWidth: 3,
      borderLeftWidth: 3,
      borderColor: colors.accent,
      borderBottomLeftRadius: 8
    },
    scanCornerBR: {
      position: 'absolute',
      bottom: 0,
      right: 0,
      width: 28,
      height: 28,
      borderBottomWidth: 3,
      borderRightWidth: 3,
      borderColor: colors.accent,
      borderBottomRightRadius: 8
    },
    permissionBox: {
      padding: spacing.lg,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass,
      alignItems: 'center',
      gap: spacing.sm
    },
    permissionTitle: {
      ...typography.subtitle,
      color: colors.textPrimary
    },
    permissionText: {
      ...typography.body,
      color: colors.textSecondary,
      textAlign: 'center'
    },
    permissionActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      justifyContent: 'center'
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
    footerActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      justifyContent: 'center'
    },
    primaryBtn: {
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.lg,
      borderRadius: radius.md,
      backgroundColor: colors.accent
    },
    primaryBtnText: {
      ...typography.label,
      color: '#06141a'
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
