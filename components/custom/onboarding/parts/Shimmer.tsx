// Rows Mera is still writing or reading. A soft pulse where motion is allowed; in Lite mode and
// under Reduce Motion the label shows as plain faint text instead (decision 15). Either way a
// screen reader hears the label once ("Mera is writing").
import React, { useEffect } from 'react';
import { StyleSheet, Text, View, type DimensionValue } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';

interface ShimmerProps {
  label: string;
  /** Bar widths, one bar per entry. */
  bars?: DimensionValue[];
  barHeight?: number;
  /** Chip-shaped pills in a wrapping row, for chips still on their way. Still pills, not the label, where
   *  motion is off: the space they hold is the point. */
  pills?: boolean;
  testID?: string;
}

const PILL_WIDTHS = [96, 128, 84, 112];

export default function Shimmer({
  label,
  bars = ['90%', '60%'],
  barHeight = 12,
  pills,
  testID,
}: ShimmerProps) {
  const colors = useColors();
  const dir = useOnboardingDirection();
  const motion = useMotionAllowed();
  const opacity = useSharedValue(0.5);
  useEffect(() => {
    if (!motion) return;
    opacity.value = withRepeat(withTiming(1, { duration: 700 }), -1, true);
    return () => cancelAnimation(opacity);
  }, [motion, opacity]);
  const pulse = useAnimatedStyle(() => ({ opacity: opacity.value }));

  if (pills) {
    return (
      <View
        accessible
        accessibilityLabel={label}
        style={[styles.pills, { flexDirection: dir.row }]}
        testID={testID}
      >
        {PILL_WIDTHS.map((width) => (
          <Animated.View
            key={width}
            style={[
              styles.pill,
              { width, backgroundColor: colors.surfaceRaised },
              motion ? pulse : null,
            ]}
          />
        ))}
      </View>
    );
  }
  if (!motion) {
    return (
      <Text style={[styles.still, { color: colors.ink3 }, dir.text]} testID={testID}>
        {label}
      </Text>
    );
  }
  return (
    <View accessible accessibilityLabel={label} style={styles.wrap} testID={testID}>
      {bars.map((width, i) => (
        <Animated.View
          key={i}
          style={[
            styles.bar,
            {
              width,
              height: barHeight,
              backgroundColor: colors.surfaceRaised,
              alignSelf: dir.rtl ? 'flex-end' : 'flex-start',
            },
            pulse,
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6, paddingVertical: 2 },
  bar: { borderRadius: 4 },
  still: { fontSize: 13, lineHeight: 20 },
  // The size of a chip (parts/Chips), so nothing moves when the chips land.
  pills: { flexWrap: 'wrap', gap: 8 },
  pill: { height: 36, borderRadius: 18 },
});
