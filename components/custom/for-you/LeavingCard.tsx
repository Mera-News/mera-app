import { FADE_MS, FLY_MS, LEAVE_HOLD_MS } from '@/components/custom/for-you/fact-list-rows';
import { useMotionAllowed } from '@/lib/motion-gate';
import React, { useEffect, useRef } from 'react';
import { useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

/**
 * The wrapper every story row on the fact screen and every not-read row on the
 * Feed renders through (a suggested one on the Feed never flies off: it goes
 * while the Feed is off screen), so a story that starts leaving keeps its mounted card (no image reload, no new
 * translation). While `leaving`, the story stays in its place for a second,
 * then flies off the bottom of the screen while its slot closes, so the cards
 * below move up. With motion off (Lite or Reduce Motion) it fades and
 * collapses quickly instead. `onGone(id)` runs when the slot has closed.
 */
const LeavingCard: React.FC<{
  id: string;
  leaving: boolean;
  onGone: (id: string) => void;
  /** The wrapper's testID while leaving. */
  testID?: string;
  children: React.ReactNode;
}> = ({ id, leaving, onGone, testID = 'fact-feed-leaving', children }) => {
  const motion = useMotionAllowed();
  const screenHeight = useWindowDimensions().height;
  const measured = useRef(0);
  const started = useRef(false);
  const progress = useSharedValue(0);
  const height = useSharedValue(-1);

  useEffect(() => {
    if (!leaving) {
      // A story that came back mid-leave gets its full slot and card again.
      if (started.current) {
        started.current = false;
        height.set(-1);
        progress.set(0);
      }
      return undefined;
    }
    const ms = motion ? FLY_MS : FADE_MS;
    const start = setTimeout(() => {
      started.current = true;
      height.set(measured.current);
      height.set(withTiming(0, { duration: ms }));
      progress.set(withTiming(1, { duration: ms }));
    }, LEAVE_HOLD_MS);
    const end = setTimeout(() => onGone(id), LEAVE_HOLD_MS + ms);
    return () => {
      clearTimeout(start);
      clearTimeout(end);
    };
  }, [leaving, motion, height, progress, id, onGone]);

  const slot = useAnimatedStyle(() => (height.get() >= 0 ? { height: height.get() } : {}));
  const card = useAnimatedStyle(() => ({
    opacity: 1 - progress.get(),
    transform: [{ translateY: motion ? progress.get() * screenHeight : 0 }],
  }));

  return (
    <Animated.View
      testID={leaving ? testID : undefined}
      style={[slot, motion ? null : { overflow: 'hidden' }]}
      onLayout={(e) => {
        if (!started.current) measured.current = e.nativeEvent.layout.height;
      }}
      pointerEvents={leaving ? 'none' : 'auto'}
      // A leaving card is no longer a story here: VoiceOver and TalkBack skip it.
      accessibilityElementsHidden={leaving}
      importantForAccessibility={leaving ? 'no-hide-descendants' : 'auto'}
    >
      <Animated.View style={card}>{children}</Animated.View>
    </Animated.View>
  );
};

export default LeavingCard;
