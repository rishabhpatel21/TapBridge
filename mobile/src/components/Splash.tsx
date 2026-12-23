import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useLogoEntrance } from '../hooks/useMotionStyles';
import { darkColors } from '../theme/colors';
import { LottieMoment } from './LottieMoment';

const RING_SIZES = [250, 200, 150];
const MARK_SIZE = 96;
const STAGE_SIZE = 260;

// Shown before fonts and providers are ready, so it uses the fixed dark
// Mint colours instead of the theme context.
export const Splash = () => {
  const entrance = useLogoEntrance();
  return (
    <View style={styles.screen}>
      <Animated.View style={[styles.stage, entrance]}>
        <LottieMoment
          name="splash-logo"
          size={STAGE_SIZE}
          tints={{ accent: darkColors.accent, ink: darkColors.bg }}
          fallback={
            <>
              {RING_SIZES.map((size) => (
                <View
                  key={size}
                  style={[styles.ring, { height: size, width: size, borderRadius: size / 2 }]}
                />
              ))}
              <View style={styles.mark}>
                <Ionicons name="infinite" size={52} color={darkColors.bg} />
              </View>
            </>
          }
        />
      </Animated.View>
      <Animated.Text style={[styles.name, entrance]}>TapBridge</Animated.Text>
      <Animated.Text style={[styles.tagline, entrance]}>Your PC, in your pocket</Animated.Text>
    </View>
  );
};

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
