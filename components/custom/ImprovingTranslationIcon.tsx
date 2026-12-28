// The translate glyph while a better translation is on its way: a thin outline that turns bold stroke
// by stroke, then today's plain glyph. Decorative: the host says "Improving translation" itself.
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { Appear } from '@/components/ui/appear';
import { useAnimationsActive } from '@/lib/hooks/use-is-focused-safe';
import { loopRuns, useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

const LOOP_MS = 1200;

const OUTLINE = [
  'M9 2V5',
  'M1 5H17',
  'M13.1 5C12.2 8.4 10.7 10.9 8.7 12.9L3.3 18.3',
  'M5.7 8C6.8 10.2 8.2 12 9.7 13.4L12.5 16.1',
  'M13 22L17.4 10.5',
  'M17.6 10.5L22 22',
  'M14.6 18H20.4',
];

/** The bold strokes, when each starts to appear (share of the loop), and whether the still frame shows it. */
const STROKES = [
  { d: 'M8 2H10V4H8Z', at: 0, still: 1 },
  { d: 'M1 4H17V5.99H1Z', at: 0.0917, still: 1 },
  { d: 'M12.17 5.99H14.07C13.34 8.36 12.1 10.59 10.36 12.53L10.33 12.56L9 14L4 19L2.58 17.58L7.67 12.56L9 11.35C10.44 9.75 11.5 7.92 12.17 5.99Z', at: 0.1833, still: 1 },
  { d: 'M4.69 8H6.69C7.3 9.19 8.07 10.32 9 11.35L10.33 12.56L12.87 15.07L12.11 17.11L9 14L7.67 12.56C6.42 11.17 5.42 9.63 4.69 8Z', at: 0.275, still: 1 },
  { d: 'M16.5 10H17.5V12.67L14 22H12Z', at: 0.3667, still: 0 },
  { d: 'M17.5 10H18.5L23 22H21L17.5 12.67Z', at: 0.4583, still: 0 },
  { d: 'M15.88 17H19.12L19.87 19H15.12Z', at: 0.55, still: 0 },
];

const ImprovingTranslationIcon: React.FC<{ working: boolean; size?: number; color?: string }> = ({ working, size = 16, color: own }) => {
  const quiet = useColors().ink3;
  const color = own ?? quiet;
  const runs = loopRuns(useAnimationsActive(), useMotionAllowed(), !working);
  const [worked, setWorked] = useState(working);
  if (working && !worked) setWorked(true);
  const [clock] = useState(() => new Animated.Value(0));
  const box = { width: size, height: size };

  useEffect(() => {
    if (!runs) return;
    clock.setValue(0);
    const loop = Animated.loop(Animated.timing(clock, { toValue: 1, duration: LOOP_MS, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [runs, clock]);

  if (!working) {
    return (
      <View testID="improving-translation-done" style={box} {...DECORATIVE_ICON_A11Y}>
        <Appear animateOnMount={worked}>
          <MaterialIcons name="translate" size={size} color={color} />
        </Appear>
      </View>
    );
  }
  return (
    <View testID="improving-translation" style={box} {...DECORATIVE_ICON_A11Y}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        {OUTLINE.map((d) => (
          <Path key={d} d={d} fill="none" stroke={color} strokeWidth={1} strokeLinejoin="round" />
        ))}
      </Svg>
      {STROKES.map((s) => (
        <Animated.View
          key={s.d}
          style={[
            StyleSheet.absoluteFill,
            { opacity: runs ? clock.interpolate({ inputRange: [0, s.at, s.at + 0.1, 0.9, 1], outputRange: [0, 0, 1, 1, 0] }) : s.still },
          ]}
        >
          <Svg width={size} height={size} viewBox="0 0 24 24">
            <Path d={s.d} fill={color} />
          </Svg>
        </Animated.View>
      ))}
    </View>
  );
};

export default React.memo(ImprovingTranslationIcon);
