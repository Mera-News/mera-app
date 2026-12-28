// The you tab's stack. It reports where the tab bar's top is, for the
// one app-wide Mera button (mounted at the logged-in root, which cannot see the bar).
import { Stack } from 'expo-router';
import { View } from 'react-native';

import { useReportTabBarClearance } from '@/lib/navigation/tab-bar';
import { useRestoreInProgress } from '@/lib/navigation/use-restore-state';
import { useSetupOn } from '@/lib/setup/setup-store';
import { useColors } from '@/lib/theme/tokens';

// A link that opens a screen of this tab in a closed app has the tab's root under it, for Back.
export const unstable_settings = { anchor: 'index' };

export default function StackLayout() {
  const colors = useColors();
  // Pushes use the platform's own transition (owner: library animations). A restore rebuilds the
  // stacks with no animation.
  const restoring = useRestoreInProgress();
  const { ref, onLayout } = useReportTabBarClearance();
  // In setup an edge swipe goes back a question, so the pushed Notifications screen has none of its own.
  const setup = useSetupOn();
  return (
    <View ref={ref} onLayout={onLayout} style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false, scrollEdgeEffects: { top: 'hidden' }, contentStyle: { backgroundColor: colors.base }, ...(restoring ? { animation: 'none' } : null) }}>
        <Stack.Screen name="notifications" options={{ gestureEnabled: !setup }} />
      </Stack>
    </View>
  );
}
