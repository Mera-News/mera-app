// The top bar's working state (owner), in the scanner's blue (fixed in both themes). While a page
// translates a soft band sweeps across the bar from the leading edge, like an indeterminate progress bar.
// While the cloud sharpens the text the whole bar is a stronger gradient that keeps flowing the same way.
// It runs on Lite phones too (owner); only Reduce Motion stills it, to a flat tint, and the bar's words
// carry the state there.

import { systemReduceMotion } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, I18nManager, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

const SWEEP_MS = 1600;
const BAND = 0.4; // of the bar's width
const BAND_STOPS = [{ at: 0, opacity: 0 }, { at: 0.5, opacity: 0.3 }, { at: 1, opacity: 0 }];
// The flowing gradient: two equal waves over twice the bar's width, moved by one, so it has no seam.
// At 0.45 the bar's words keep 4.5:1 in both themes.
const WAVES = [0, 0.25, 0.5, 0.75, 1].map((at, i) => ({ at, opacity: i % 2 ? 0.45 : 0.12 }));

const TranslatingSweep: React.FC<{ sharpening?: boolean }> = ({ sharpening = false }) => {
  const [width, setWidth] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const still = systemReduceMotion();
  const blue = useColors().work;

  useEffect(() => {
    if (!width || still) return;
    x.setValue(0);
    const loop = Animated.loop(Animated.timing(x, { toValue: 1, duration: SWEEP_MS, easing: sharpening ? Easing.linear : Easing.inOut(Easing.cubic), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [width, still, sharpening, x]);

  const band = width * (sharpening ? 2 : BAND);
  const path = sharpening ? [-width, 0] : [-band, width];
  const id = sharpening ? 'browser-flow' : 'browser-sweep';
  return (
    <View
      testID="browser-translating-sweep"
      pointerEvents="none"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }, still ? { backgroundColor: blue, opacity: sharpening ? 0.3 : 0.14 } : null]}
    >
      {width > 0 && !still ? (
        <Animated.View
          testID={sharpening ? 'browser-sharpening-flow' : 'browser-translating-band'}
          style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: band, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: I18nManager.isRTL ? [path[1], path[0]] : path }) }] }}
        >
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
                {(sharpening ? WAVES : BAND_STOPS).map((s) => (
                  <Stop key={s.at} offset={s.at} stopColor={blue} stopOpacity={s.opacity} />
                ))}
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill={`url(#${id})`} />
          </Svg>
        </Animated.View>
      ) : null}
    </View>
  );
};

export default React.memo(TranslatingSweep);
