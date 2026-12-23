import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useScreenLayout } from '../hooks/useScreenLayout';

/**
 * Fills the screen on phones; on tablets it is a centred column with the single-column width cap,
 * for full-screen forms and lists (Add apps, Security) that would otherwise stretch edge to edge.
 */
export const ScreenColumn = ({ children }: { children: React.ReactNode }) => {
  const { tablet, columnMaxWidth } = useScreenLayout();
  return (
    <View style={[styles.column, tablet && { ...styles.tablet, maxWidth: columnMaxWidth }]}>
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  column: { flex: 1 },
  tablet: { width: '100%', alignSelf: 'center' }
});
