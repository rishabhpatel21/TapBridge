import React, { useMemo } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeContext';
import { radius } from '../theme/spacing';
import { typography } from '../theme/typography';
import { NeuView } from './NeuView';
import { TabLabel } from './TabLabel';
import { useSlidingPill } from '../hooks/useSlidingPill';

export type ControlsSection = 'media' | 'obs';

const SECTIONS: { id: ControlsSection; label: string }[] = [
  { id: 'media', label: 'Media' },
  { id: 'obs', label: 'OBS' }
];
const SWITCH_HEIGHT = 44;
const HIT_SLOP = { top: 2, bottom: 2, left: 0, right: 0 };

type Props = { value: ControlsSection; onChange: (next: ControlsSection) => void };

/** Two-part pill at the top of the controls: the selected half is an accent pill. */
export const SectionSwitch = ({ value, onChange }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { onTabLayout, pillStyle } = useSlidingPill(value);
  return (
    <NeuView variant="inset" radius={radius.pill} style={styles.track}>
      <Animated.View pointerEvents="none" style={[styles.pill, pillStyle]} />
      {SECTIONS.map((section) => {
        const selected = section.id === value;
        return (
          <Pressable
            key={section.id}
            style={styles.half}
            onLayout={onTabLayout(section.id)}
            hitSlop={HIT_SLOP}
            onPress={() => onChange(section.id)}
            accessibilityRole="tab"
            accessibilityLabel={section.label}
            accessibilityState={{ selected }}
          >
            <TabLabel
              active={selected}
              inactiveColor={colors.textSecondary}
              activeColor={colors.onAccent}
              style={styles.text}
            >
              {section.label}
            </TabLabel>
          </Pressable>
        );
      })}
    </NeuView>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    track: { height: SWITCH_HEIGHT, flexDirection: 'row', overflow: 'hidden' },
    half: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill
    },
    pill: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      borderRadius: radius.pill,
      backgroundColor: colors.accent
    },
    text: { ...typography.subtitle }
  });
