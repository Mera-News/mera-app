// A single hour wheel (decision 3: whole hours, no minutes). Five rows tall with the chosen hour in
// the middle band; scroll or tap a row to choose. With no hour yet (`hour` null) it rests on the phone's
// current hour and draws no row as chosen. To a screen reader it is ONE adjustable control: swipe up or
// down changes the hour. It is a plain ScrollView (not a FlatList) because the step already scrolls, and
// 24 rows cost nothing.
import React, { useEffect, useRef, useState } from 'react';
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
import { GlowHere } from '@/components/custom/setup/SetupGlow';
import { SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';

const ROW = 44;
const VISIBLE = 5;
const HOURS = Array.from({ length: 24 }, (_, h) => h);

interface HourWheelProps {
  /** Null until the reader has chosen. */
  hour: number | null;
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
  const [rest] = useState(() => hour ?? new Date().getHours());
  const scrolledTo = useRef(rest);
  // Android reports a momentum end when it places the column itself: only a finger's scroll chooses.
  const dragged = useRef(false);

  // A change from outside the scroll (a tap, a screen reader's swipe) moves the column.
  useEffect(() => {
    if (hour === null || scrolledTo.current === hour) return;
    scrolledTo.current = hour;
    ref.current?.scrollTo({ y: hour * ROW, animated: true });
  }, [hour]);

  // Until a finger moves it. The first offset can land before the rows do, or while the sheet is still
  // sliding in, and iOS then leaves the column between two hours.
  const place = () => {
    if (!dragged.current) ref.current?.scrollTo({ y: scrolledTo.current * ROW, animated: false });
  };

  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!dragged.current) return;
    const next = Math.min(23, Math.max(0, Math.round(e.nativeEvent.contentOffset.y / ROW)));
    scrolledTo.current = next;
    if (next !== hour) onChange(next);
  };

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={hour === null ? undefined : { text: format(hour) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => {
        const from = hour ?? scrolledTo.current;
        if (e.nativeEvent.actionName === 'increment') onChange(Math.min(23, from + 1));
        else if (e.nativeEvent.actionName === 'decrement') onChange(Math.max(0, from - 1));
      }}
      style={{ height: ROW * VISIBLE }}
      testID={testID}
    >
      {/* The band says "this one is chosen", so it waits for a choice. */}
      {hour === null ? null : (
        <View
          pointerEvents="none"
          style={[
            styles.band,
            { borderColor: colors.line, backgroundColor: colors.surfaceRaised, top: ROW * 2 },
          ]}
          testID={testID ? `${testID}-band` : undefined}
        >
          <GlowHere name="row" level="marked" r={12} />
        </View>
      )}
      <ScrollView
        ref={ref}
        testID={testID ? `${testID}-scroll` : undefined}
        // A tap on the status bar would send the picked hour to midnight.
        scrollsToTop={false}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        snapToInterval={ROW}
        decelerationRate="fast"
        contentOffset={{ x: 0, y: rest * ROW }}
        contentContainerStyle={{ paddingVertical: ROW * 2 }}
        onLayout={place}
        onContentSizeChange={place}
        onScrollBeginDrag={() => (dragged.current = true)}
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
