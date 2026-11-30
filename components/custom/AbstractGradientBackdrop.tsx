import React from 'react';
import { StyleSheet, View } from 'react-native';

import { useColors } from '@/lib/theme/tokens';

export interface AbstractGradientBackdropProps {
  /** Accepted and ignored: the backdrop is a flat base now; call sites still pass them. */
  seed?: string;
  frame?: number;
}

/** The page backdrop: a flat `base` fill. No gradient, clock or animation. */
const AbstractGradientBackdropImpl: React.FC<AbstractGradientBackdropProps> = () => {
  const c = useColors();
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.base }]} />;
};

export const AbstractGradientBackdrop = React.memo(AbstractGradientBackdropImpl);
AbstractGradientBackdrop.displayName = 'AbstractGradientBackdrop';

export default AbstractGradientBackdrop;
