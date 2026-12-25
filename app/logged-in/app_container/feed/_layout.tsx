// The For you tab's stack: the Feed and Profile pages, One interest and
// Profile's screens (facts, fact, locations, sources, activity) pushed on top of
// them, so switching tabs and back keeps it open and re-tapping Feed pops to
// the list. It reports where the tab bar's top is, for the
// one app-wide Mera button (mounted at the logged-in root, which cannot see the bar).
import { Stack } from 'expo-router';
import { View } from 'react-native';

import { useReportTabBarClearance } from '@/lib/navigation/tab-bar';
import { useRestoreInProgress } from '@/lib/navigation/use-restore-state';
import { useColors } from '@/lib/theme/tokens';

// A link that opens a screen of this tab in a closed app has the tab's root under it, for Back.
export const unstable_settings = { anchor: 'index' };

export default function FeedStackLayout() {
  const colors = useColors();
  // Pushes use the platform's own transition (owner: library animations). A restore rebuilds the
  // stacks with no animation.
  const restoring = useRestoreInProgress();
  const { ref, onLayout } = useReportTabBarClearance();
  return (
    <View ref={ref} onLayout={onLayout} style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false, scrollEdgeEffects: { top: 'hidden' }, contentStyle: { backgroundColor: colors.base }, ...(restoring ? { animation: 'none' } : null) }}>
        <Stack.Screen name="index" />
        <Stack.Screen
          name="interest"
          // A hop from an interest's "Next" row (via: 'next') replaces the
          // screen with the next interest; it crossfades rather than sliding.
          options={({ route }) => ({
            animation: restoring
              ? 'none'
              : (route.params as { via?: string } | undefined)?.via === 'next'
                ? 'fade'
                : 'default',
            // iOS's native fade is 500 ms untimed (owner: snappy). iOS only; Android's is 150 ms.
            animationDuration: 150,
          })}
        />
      </Stack>
    </View>
  );
}
