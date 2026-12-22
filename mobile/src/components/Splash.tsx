import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { darkColors } from '../theme/colors';

const RING_SIZES = [250, 200, 150];
const MARK_SIZE = 96;

// Shown before fonts and providers are ready, so it uses the fixed dark
// Mint colours instead of the theme context.
export const Splash = () => (
  <View style={styles.screen}>
    <View style={styles.stage}>
      {RING_SIZES.map((size) => (
        <View
          key={size}
          style={[styles.ring, { height: size, width: size, borderRadius: size / 2 }]}
        />
      ))}
      <View style={styles.mark}>
        <Ionicons name="infinite" size={52} color={darkColors.bg} />
      </View>
    </View>
    <Text style={styles.name}>TapBridge</Text>
    <Text style={styles.tagline}>Your PC, in your pocket</Text>
  </View>
);

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: darkColors.bg
  },
  stage: {
    height: 260,
    width: 260,
    alignItems: 'center',
    justifyContent: 'center'
  },
  ring: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: darkColors.outlineStrong
  },
  mark: {
    height: MARK_SIZE,
    width: MARK_SIZE,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: darkColors.accent
  },
  name: {
    fontSize: 32,
    fontWeight: '700',
    color: darkColors.textPrimary,
    marginTop: 8
  },
  tagline: {
    fontSize: 14,
    color: darkColors.textSecondary,
    marginTop: 4
  }
});
