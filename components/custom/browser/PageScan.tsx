// The scanner line (owner): when a translation step lands, a blue line sweeps the visible
// page once, down when the page is translated, up when the cloud's sharper text lands. Drawn by the
// app over the native view, never inside the page, and it takes no touches. The caller mounts it only
// when motion is allowed (not in Lite, not under Reduce Motion).

import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

// Owner's values: fixed colours, the same in both themes, so the line reads over any page.
const LINE = 4;
const TRAIL = 68;
const SCAN_MS = 700;
/** The one translation blue: this line and the bar's sweep band (`TranslatingSweep`). */
export const SCAN_BLUE = '#2F8BFF';
const TRAIL_COLOR = 'rgb(76,158,255)';

export type ScanDirection = 'down' | 'up';

const PageScan: React.FC<{ direction: ScanDirection; onDone: () => void }> = ({ direction, onDone }) => {
  const [height, setHeight] = useState(0);
  const y = useSharedValue(0);
  const down = direction === 'down';
  const span = LINE + TRAIL;

  useEffect(() => {
    if (!height) return;
    // The trail rides behind the line: above it going down, below it going up.
    const [from, to] = down ? [-span, height] : [height, -span];
    y.set(from);
    y.set(
      withTiming(to, { duration: SCAN_MS, easing: Easing.inOut(Easing.quad) }, (done) => {
        if (done) runOnJS(onDone)();
      }),
    );
  }, [height, down, span, y, onDone]);

  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const id = `browser-scan-${direction}`;
  const trail = (
    <Svg width="100%" height={TRAIL}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={TRAIL_COLOR} stopOpacity={down ? 0 : 0.5} />
          <Stop offset="0.5" stopColor={TRAIL_COLOR} stopOpacity={0.18} />
          <Stop offset="1" stopColor={TRAIL_COLOR} stopOpacity={down ? 0.5 : 0} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height={TRAIL} fill={`url(#${id})`} />
    </Svg>
  );
  const line = <View style={{ height: LINE, backgroundColor: SCAN_BLUE }} />;

  return (
    <View
      testID={`browser-page-scan-${direction}`}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
    >
      {height > 0 ? (
        <Animated.View style={[{ position: 'absolute', left: 0, right: 0, top: 0, height: span }, style]}>
          {down ? trail : line}
          {down ? line : trail}
        </Animated.View>
      ) : null}
    </View>
  );
};

export default React.memo(PageScan);
