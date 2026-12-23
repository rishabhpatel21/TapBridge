import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AnimatedModal } from './AnimatedModal';
import { NeuView } from './NeuView';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { fontFamily, typography } from '../theme/typography';

const HANDLE_WIDTH = 48;
const HANDLE_HEIGHT = 5;
const CLOSE_DRAWN = 36;
const CLOSE_TOUCH = 44;
const DIALOG_MAX_WIDTH = 700;
/** Room taken by the dialog's own margin and the header in landscape, so the list can scroll. */
const DIALOG_MARGIN = 32;
const HEADER_ALLOWANCE = 84;

type Props = {
  visible: boolean;
  title: string;
  subtitle?: string;
  /** Read out for the close button. */
  closeLabel?: string;
  onClose: () => void;
  /** Called with the height the content may use, so a list can scroll inside the sheet. */
  children: (layout: { landscape: boolean; contentMaxHeight: number }) => React.ReactNode;
};

/**
 * The frame shared by the OBS sheets: a bottom sheet with a handle in portrait, a centred dialog
 * in landscape, a title, an optional subtitle and a raised round close button. The content is
 * given the height left for it and scrolls inside.
 */
export const ObsSheet = ({
  visible,
  title,
  subtitle,
  closeLabel = 'Close',
  onClose,
  children
}: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { landscape } = useScreenLayout();
  const { height } = useWindowDimensions();
  // The sheet is capped at 92% of the screen in portrait; the dialog uses what is left of it.
  const contentMaxHeight = Math.max(
    120,
    landscape ? height - DIALOG_MARGIN - HEADER_ALLOWANCE : height * 0.92 - HEADER_ALLOWANCE
  );

  return (
    <AnimatedModal
      visible={visible}
      onClose={onClose}
      variant={landscape ? 'center' : 'sheet'}
      backdropColor="rgba(0, 0, 0, 0.55)"
      closeLabel={closeLabel}
    >
      <View
        style={[styles.card, landscape ? styles.dialog : styles.sheet]}
        accessibilityViewIsModal
      >
        {landscape ? null : <View style={styles.handle} />}
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title} accessibilityRole="header">
              {title}
            </Text>
            {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
          </View>
          <Pressable
            style={styles.closeTouch}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
          >
            <NeuView radius={CLOSE_DRAWN / 2} style={styles.closeDrawn}>
              <Ionicons name="close" size={18} color={colors.textPrimary} />
            </NeuView>
          </Pressable>
        </View>
        {children({ landscape, contentMaxHeight })}
      </View>
    </AnimatedModal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    card: { backgroundColor: colors.panel, flexShrink: 1 },
    sheet: {
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      paddingTop: spacing.sm
    },
    dialog: {
      width: '100%',
      maxWidth: DIALOG_MAX_WIDTH,
      alignSelf: 'center',
      borderRadius: radius.xl,
      paddingTop: spacing.md
    },
    handle: {
      alignSelf: 'center',
      width: HANDLE_WIDTH,
      height: HANDLE_HEIGHT,
      borderRadius: radius.pill,
      backgroundColor: colors.outline,
      marginBottom: spacing.xs
    },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      paddingLeft: spacing.lg,
      // The close button's touch area is wider than what is drawn; this keeps it on the margin.
      paddingRight: spacing.lg - (CLOSE_TOUCH - CLOSE_DRAWN) / 2
    },
    headerText: { flex: 1, gap: spacing.xxs, paddingTop: spacing.xxs },
    title: { ...typography.title, fontFamily: fontFamily.bold, color: colors.textPrimary },
    subtitle: { ...typography.body, color: colors.textSecondary },
    closeTouch: {
      width: CLOSE_TOUCH,
      height: CLOSE_TOUCH,
      alignItems: 'center',
      justifyContent: 'center'
    },
    closeDrawn: {
      width: CLOSE_DRAWN,
      height: CLOSE_DRAWN,
      alignItems: 'center',
      justifyContent: 'center'
    }
  });
