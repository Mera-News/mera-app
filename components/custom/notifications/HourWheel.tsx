// A single hour wheel (decision 3: whole hours, no minutes). Five rows tall with the chosen hour in
// the middle band; scroll or tap a row to choose. To a screen reader it is ONE adjustable control:
// swipe up or down changes the hour. It is a plain ScrollView (not a FlatList) because the step
// already scrolls, and 24 rows cost nothing.
import React, { useEffect, useRef } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';

const ROW = 44;
const VISIBLE = 5;
const HOURS = Array.from({ length: 24 }, (_, h) => h);

interface HourWheelProps {
  hour: number;
  onChange: (hour: number) => void;
  /** The hour as the phone shows it ("08:00", "8:00 AM"). */
  format: (hour: number) => string;
  /** Names the control for screen readers ("Hour"). */
  label: string;
  testID?: string;
}

export default function HourWheel({ hour, onChange, format, label, testID }: HourWheelProps) {
  const colors = useColors();
  const dir = useOnboardingDirection();
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const scrolledTo = useRef(hour);

  // A change from outside the scroll (a tap, a screen reader's swipe) moves the column.
  useEffect(() => {
    if (scrolledTo.current === hour) return;
    scrolledTo.current = hour;
    ref.current?.scrollTo({ y: hour * ROW, animated: true });
  }, [hour]);

  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.min(23, Math.max(0, Math.round(e.nativeEvent.contentOffset.y / ROW)));
    scrolledTo.current = next;
    if (next !== hour) onChange(next);
  };

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: format(hour) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'increment') onChange(Math.min(23, hour + 1));
        else if (e.nativeEvent.actionName === 'decrement') onChange(Math.max(0, hour - 1));
      }}
      style={[styles.wheel, { height: ROW * VISIBLE }]}
      testID={testID}
    >
      <View
        pointerEvents="none"
        style={[
          styles.band,
          { borderColor: colors.line, backgroundColor: colors.surfaceRaised, top: ROW * 2 },
        ]}
      />
      <ScrollView
        ref={ref}
        testID={testID ? `${testID}-scroll` : undefined}
        // A tap on the status bar would send the picked hour to midnight.
        scrollsToTop={false}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        snapToInterval={ROW}
        decelerationRate="fast"
        contentOffset={{ x: 0, y: hour * ROW }}
        contentContainerStyle={{ paddingVertical: ROW * 2 }}
        onMomentumScrollEnd={settle}
        onScrollEndDrag={settle}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        {HOURS.map((h) => (
          <Pressable
            key={h}
            onPress={() => onChange(h)}
            style={styles.row}
            testID={testID ? `${testID}-${h}` : undefined}
          >
            <Text
              // The rows are 44 tall.
              maxFontSizeMultiplier={SHEET_MAX_SCALE}
              style={[
                styles.text,
                {
                  color: h === hour ? colors.ink : colors.ink3,
                  fontWeight: h === hour ? '600' : '400',
                },
                dir.text,
              ]}
            >
              {format(h)}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wheel: { overflow: 'hidden' },
  band: {
    position: 'absolute',
    start: 0,
    end: 0,
    height: ROW,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  row: { height: ROW, alignItems: 'center', justifyContent: 'center' },
  text: { fontSize: 20, lineHeight: 30 },
});
