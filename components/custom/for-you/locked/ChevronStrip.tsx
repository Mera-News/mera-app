// The row of forward chevrons above the tab bar: eight, each one 150 ms behind the last, on the same
// clock as the scene (a period that divides the loop, so the wrap never jumps). Mirrors in RTL.
import React from 'react';
import { View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { inlineSign } from '@/lib/motion';
import { useColors } from '@/lib/theme/tokens';

import { Fx } from './Fx';

const COUNT = 8;
const STEP_MS = 150;

export function ChevronStrip({ clock }: { readonly clock: SharedValue<number> }) {
  const colors = useColors();
  const flip = inlineSign() === -1;
  return (
    <View
      testID="feed-locked-chevrons"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ flexDirection: 'row', gap: 2, alignItems: 'center', justifyContent: 'center' }}
    >
      {Array.from({ length: COUNT }, (_, i) => (
        <Fx key={i} clock={clock} track="chev" delayMs={i * STEP_MS}>
          <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" style={flip ? { transform: [{ scaleX: -1 }] } : undefined}>
            <Path d="M9 5l7 7-7 7" stroke={colors.ink} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        </Fx>
      ))}
    </View>
  );
}
