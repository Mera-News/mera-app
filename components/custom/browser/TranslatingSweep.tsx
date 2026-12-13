// The top bar's working state (owner), while a page translates and while the cloud sharpens it: a soft
// band of the scanner's blue (fixed in both themes) sweeps across the whole bar, like an indeterminate progress bar, from the
// leading edge. It runs on Lite phones too (owner); only Reduce Motion stills it, to a flat tint, and the
// bar's words carry the state there.

import { systemReduceMotion } from '@/lib/motion-gate';
import { SCAN_BLUE } from '@/components/custom/browser/PageScan';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, I18nManager, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

const SWEEP_MS = 1600;
const BAND = 0.4; // of the bar's width
const PEAK = 0.3;

const TranslatingSweep: React.FC = () => {
  const [width, setWidth] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const still = systemReduceMotion();

  useEffect(() => {
    if (!width || still) return;
    x.setValue(0);
    const loop = Animated.loop(Animated.timing(x, { toValue: 1, duration: SWEEP_MS, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [width, still, x]);

  const band = width * BAND;
  return (
    <View
      testID="browser-translating-sweep"
      pointerEvents="none"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }, still ? { backgroundColor: SCAN_BLUE, opacity: 0.14 } : null]}
    >
      {width > 0 && !still ? (
        <Animated.View
          testID="browser-translating-band"
          style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: band, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: I18nManager.isRTL ? [width, -band] : [-band, width] }) }] }}
        >
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id="browser-sweep" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={SCAN_BLUE} stopOpacity={0} />
                <Stop offset="0.5" stopColor={SCAN_BLUE} stopOpacity={PEAK} />
                <Stop offset="1" stopColor={SCAN_BLUE} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#browser-sweep)" />
          </Svg>
        </Animated.View>
      ) : null}
    </View>
  );
};

export default React.memo(TranslatingSweep);
