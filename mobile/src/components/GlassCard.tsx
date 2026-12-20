import React from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import { NeuView } from './NeuView';

const CARD_PADDING = 14;

type Props = {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

/** Raised soft UI card. Kept under its old name so existing screens pick up the new look. */
export const GlassCard = ({ children, style }: Props) => (
  <NeuView style={[{ padding: CARD_PADDING }, style]}>{children}</NeuView>
);
