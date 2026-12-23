import React, { useEffect, useMemo, useState } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { parsePairingQr } from '../services/qrParser';
import { PairingQrPayload } from '../types/pairing';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import {
  SCAN_FRAME_SIZE_PX,
  TABLET_SCAN_EDGE_PX,
  TABLET_SCAN_PANEL_WIDTH_PX,
  scanFrame,
  scanSheetRect,
  scrimRectsAround
} from '../utils/scanFrame';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { ScanLine } from './ScanLine';

const STEPS = [
  'Open TapBridge on your PC',
  'Choose Pair New Device',
  'Scan the code, then approve on the PC'
];
const CORNER = 44;
const CORNER_WIDTH = 6;
// The camera image can be any colour, so the scanner chrome uses fixed
// high-contrast colours instead of theme tokens.
const SCAN_CHROME = '#ffffff';
const SCRIM_COLOR = 'rgba(0, 0, 0, 0.5)';
const CHROME_BG = 'rgba(0, 0, 0, 0.6)';
const ERROR_TINT_SUFFIX = '24';

type Props = {
  visible: boolean;
  onClose: () => void;
  onScanned: (payload: PairingQrPayload) => void;
  onUseCode?: () => void;
};

export const QrScannerModal = ({ visible, onClose, onScanned, onUseCode }: Props) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const { width, height } = useWindowDimensions();
  const { tablet, landscape } = useScreenLayout();
  const frame = useMemo(
    () => scanFrame(width, height, tablet, landscape),
    [width, height, tablet, landscape]
  );
  const sheetRect = scanSheetRect(width, tablet, landscape);
  const scrimRects = useMemo(() => scrimRectsAround(width, height, frame), [width, height, frame]);

  useEffect(() => {
    if (visible) {
      setScanned(false);
      setScanError(null);
      setTorchOn(false);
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

  const openCodeEntry = () => {
    onClose();
    onUseCode?.();
  };

  const sheetBody = (
    <>
      <View style={styles.handle} />
      <Text style={styles.sheetTitle}>Scan the QR code</Text>
      {STEPS.map((step, index) => (
        <View key={step} style={styles.stepRow}>
          <View style={styles.stepNum}>
            <Text style={styles.stepNumText}>{index + 1}</Text>
          </View>
          <Text style={styles.stepText}>{step}</Text>
        </View>
      ))}

      {scanError && (
        <View style={styles.errorBanner}>
          <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
          <Text style={styles.errorText}>{scanError}</Text>
        </View>
      )}

      {scanned && (
        <Pressable
          style={styles.outlineBtn}
          onPress={() => {
            setScanError(null);
            setScanned(false);
          }}
        >
          <Text style={styles.outlineBtnText}>Scan again</Text>
        </Pressable>
      )}
      {onUseCode && (
        <Pressable
          style={styles.cantScanBtn}
          onPress={openCodeEntry}
          accessibilityRole="button"
          hitSlop={spacing.xs}
        >
          <Text style={styles.cantScanText}>Can&apos;t scan? Type a code instead</Text>
        </Pressable>
      )}
      <Text style={styles.footnote}>Your camera is only used to read this code.</Text>
    </>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.screen}>
        {permission?.granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torchOn}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={scanned ? undefined : handleBarcodeScanned}
          />
        ) : null}

        <View style={[styles.topBar, { paddingTop: insets.top + spacing.sm }]}>
          <Pressable onPress={onClose} style={styles.roundBtn} accessibilityLabel="Close scanner">
            <Ionicons name="close" size={20} color={SCAN_CHROME} />
          </Pressable>
          <View style={styles.hint}>
            <Text style={styles.hintText}>Point at the QR on your PC</Text>
          </View>
          {permission?.granted ? (
            <Pressable
              onPress={() => setTorchOn((on) => !on)}
              style={styles.roundBtn}
              accessibilityRole="button"
              accessibilityLabel={torchOn ? 'Turn flashlight off' : 'Turn flashlight on'}
            >
              <Ionicons name={torchOn ? 'flash' : 'flash-outline'} size={20} color={SCAN_CHROME} />
            </Pressable>
          ) : (
            <View style={styles.roundBtnSpacer} />
          )}
        </View>

        {permission?.granted
          ? scrimRects.map((rect, index) => (
              <View key={index} pointerEvents="none" style={[styles.scrim, rect]} />
            ))
          : null}

        {permission?.granted ? (
          <View
            pointerEvents="none"
            style={[
              styles.frame,
              tablet && { top: frame.top, left: frame.left, alignSelf: 'auto' },
              { height: frame.size, width: frame.size }
            ]}
          >
            <ScanLine size={frame.size} />
            <View style={[styles.corner, styles.cornerTL]} />
            <View style={[styles.corner, styles.cornerTR]} />
            <View style={[styles.corner, styles.cornerBL]} />
            <View style={[styles.corner, styles.cornerBR]} />
          </View>
        ) : (
          <View
            style={[
              styles.permissionBox,
              sheetRect?.placement === 'side' && styles.permissionBoxBesideCard
            ]}
          >
            <View style={styles.permissionIcon}>
              <Ionicons name="camera-outline" size={32} color={colors.textPrimary} />
            </View>
            <Text style={styles.permissionTitle}>Camera permission required</Text>
            <Text style={styles.permissionText}>
              Allow camera access to scan the pairing QR code, or type a code instead.
            </Text>
            <Pressable
              style={styles.primaryBtn}
              onPress={() => void requestPermission()}
              accessibilityRole="button"
            >
              <Text style={styles.primaryBtnText}>Allow camera</Text>
            </Pressable>
            {permission?.canAskAgain === false && (
              <Pressable style={styles.outlineBtn} onPress={() => void Linking.openSettings()}>
                <Text style={styles.outlineBtnText}>Open settings</Text>
              </Pressable>
            )}
          </View>
        )}

        {sheetRect?.placement === 'side' ? (
          <View pointerEvents="box-none" style={[styles.sideHost, { right: sheetRect.right }]}>
            <View style={[styles.sideCard, { width: sheetRect.width }]}>{sheetBody}</View>
          </View>
        ) : (
          <View
            style={[
              styles.sheet,
              { paddingBottom: insets.bottom + spacing.md },
              sheetRect?.placement === 'bottom' && {
                left: sheetRect.left,
                right: sheetRect.left
              }
            ]}
          >
            {sheetBody}
          </View>
        )}
      </View>
    </Modal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.bg },
    topBar: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      zIndex: 2
    },
    roundBtn: {
      height: 40,
      width: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: CHROME_BG,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.35)'
    },
    roundBtnSpacer: { width: 40 },
    hint: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: radius.pill,
      backgroundColor: CHROME_BG,
      borderWidth: 1,
      borderColor: 'rgba(255, 255, 255, 0.35)'
    },
    hintText: { ...typography.label, color: SCAN_CHROME },
    scrim: { position: 'absolute', backgroundColor: SCRIM_COLOR },
    frame: {
      position: 'absolute',
      top: '14%',
      alignSelf: 'center',
      height: SCAN_FRAME_SIZE_PX,
      width: SCAN_FRAME_SIZE_PX
    },
    corner: {
      position: 'absolute',
      height: CORNER,
      width: CORNER,
      borderColor: SCAN_CHROME,
      shadowColor: '#000000',
      shadowOpacity: 0.55,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 1 },
      elevation: 4
    },
    cornerTL: {
      top: 0,
      left: 0,
      borderTopWidth: CORNER_WIDTH,
      borderLeftWidth: CORNER_WIDTH,
      borderTopLeftRadius: 12
    },
    cornerTR: {
      top: 0,
      right: 0,
      borderTopWidth: CORNER_WIDTH,
      borderRightWidth: CORNER_WIDTH,
      borderTopRightRadius: 12
    },
    cornerBL: {
      bottom: 0,
      left: 0,
      borderBottomWidth: CORNER_WIDTH,
      borderLeftWidth: CORNER_WIDTH,
      borderBottomLeftRadius: 12
    },
    cornerBR: {
      bottom: 0,
      right: 0,
      borderBottomWidth: CORNER_WIDTH,
      borderRightWidth: CORNER_WIDTH,
      borderBottomRightRadius: 12
    },
    sheet: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      padding: spacing.lg,
      gap: spacing.sm,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      backgroundColor: colors.panel
    },
    // Landscape tablets: the steps card sits to the right of the camera, centred vertically.
    sideHost: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      justifyContent: 'center'
    },
    sideCard: {
      padding: spacing.lg,
      gap: spacing.sm,
      borderRadius: radius.xxl,
      backgroundColor: colors.panel
    },
    permissionBoxBesideCard: {
      paddingBottom: 0,
      paddingRight: TABLET_SCAN_PANEL_WIDTH_PX + TABLET_SCAN_EDGE_PX
    },
    handle: {
      alignSelf: 'center',
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.outlineStrong,
      marginBottom: spacing.xs
    },
    sheetTitle: { ...typography.title, color: colors.textPrimary, marginBottom: spacing.xs },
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
    footnote: { ...typography.caption, textAlign: 'center', color: colors.textSecondary },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      padding: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.danger,
      backgroundColor: `${colors.danger}${ERROR_TINT_SUFFIX}`
    },
    errorText: { ...typography.caption, flex: 1, color: colors.danger },
    permissionBox: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.xl,
      paddingBottom: 280
    },
    permissionIcon: {
      height: 72,
      width: 72,
      borderRadius: 36,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.glassStrong,
      marginBottom: spacing.xs
    },
    permissionTitle: { ...typography.title, color: colors.textPrimary },
    permissionText: { ...typography.body, textAlign: 'center', color: colors.textSecondary },
    primaryBtn: {
      alignSelf: 'stretch',
      alignItems: 'center',
      paddingVertical: spacing.sm,
      borderRadius: radius.pill,
      backgroundColor: colors.accent
    },
    primaryBtnText: { ...typography.subtitle, color: colors.onAccent },
    outlineBtn: {
      alignItems: 'center',
      paddingVertical: spacing.sm + 2,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.outlineStrong
    },
    outlineBtnText: { ...typography.subtitle, color: colors.textPrimary },
    cantScanBtn: { alignSelf: 'center', paddingVertical: spacing.xs },
    cantScanText: {
      ...typography.label,
      color: colors.textSecondary,
      textDecorationLine: 'underline'
    }
  });
