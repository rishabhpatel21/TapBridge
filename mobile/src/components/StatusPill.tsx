import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { typography } from '../theme/typography';
import { radius, spacing } from '../theme/spacing';
import { StatusDot } from './StatusDot';

export type StatusVariant = 'connected' | 'connecting' | 'disconnected' | 'error';

type Props = {
  status: StatusVariant;
  label?: string;
};

export const StatusPill = ({ status, label }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.container}>
      <View style={styles.dot}>
        <StatusDot status={status} />
      </View>
      <Text style={styles.label}>{label ?? status}</Text>
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    container: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.neuShade,
      backgroundColor: colors.bg
    },
    dot: { marginRight: 8 },
    label: {
      ...typography.caption,
      color: colors.textSecondary,
      textTransform: 'uppercase'
    }
  });
