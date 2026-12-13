// The world tab's stack. It reports where the tab bar's top is, for the
// one app-wide Mera button (mounted at the logged-in root, which cannot see the bar).
import { Stack } from 'expo-router';
import { View } from 'react-native';

import { useReportTabBarClearance } from '@/lib/navigation/tab-bar';
import { useRestoreInProgress } from '@/lib/navigation/use-restore-state';
import { useColors } from '@/lib/theme/tokens';

export default function StackLayout() {
  const colors = useColors();
  // iOS 26 blurs whatever overlaps a scrolled list's top edge, our own sliding header included.
  // Pushes use the platform's own transition (owner: library animations). A restore rebuilds the
  // stacks with no animation.
  const restoring = useRestoreInProgress();
  const { ref, onLayout } = useReportTabBarClearance();
  return (
    <View ref={ref} onLayout={onLayout} style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false, scrollEdgeEffects: { top: 'hidden' }, contentStyle: { backgroundColor: colors.base }, ...(restoring ? { animation: 'none' } : null) }} />
    </View>
  );
}
