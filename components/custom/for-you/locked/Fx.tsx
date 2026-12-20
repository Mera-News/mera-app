// One element of the locked loop: its opacity, offset, scale and width are read from the shared clock
// through `poseAt` inside the animated style, so the whole scene is one shared value and no timers.
import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { poseAt, TRACKS, type Track, type TrackId } from './locked-timeline';

interface FxProps {
  readonly clock: SharedValue<number>;
  readonly track: TrackId | Track;
  /** The canvas's animation-delay, in ms. */
  readonly delayMs?: number;
  /** Animate the width (percent of the parent) instead of the pose. */
  readonly width?: boolean;
  readonly style?: StyleProp<ViewStyle>;
  readonly children?: React.ReactNode;
}

export function Fx({ clock, track, delayMs = 0, width = false, style, children }: FxProps) {
  const t = typeof track === 'string' ? TRACKS[track] : track;
  const animated = useAnimatedStyle(() => {
    const p = poseAt(t, clock.get() - delayMs);
    if (width) return { width: `${p.w}%` as `${number}%` };
    return {
      opacity: p.o,
      transform: [{ translateX: p.x }, { translateY: p.y }, { scale: p.s }, { scaleX: p.sx }],
    };
  });
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

/** A text stand-in: a rounded bar `w` percent wide. */
export function Bar({ w, color, h = 5 }: { w: number; color: string; h?: number }) {
  return <View style={{ height: h, borderRadius: 3, backgroundColor: color, width: `${w}%` }} />;
}
