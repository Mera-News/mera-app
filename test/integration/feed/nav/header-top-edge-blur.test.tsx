// iOS can blur a header's own scroller, so each one holds the native view that turns that off.
// This catches a scroller that loses it; the blur itself shows only on a device or simulator.
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import PageStrip from '@/components/custom/nav/PageStrip';
import type { PageId } from '@/components/custom/nav/page-registry';
import { SegmentedControl } from '@/components/ui/segmented-control';

jest.mock('expo-modules-core', () => ({
  ...jest.requireActual('expo-modules-core'),
  requireOptionalNativeModule: (n: string) => (n === 'MeraScrollEdge' ? {} : null),
  requireNativeViewManager: () => jest.requireActual('react-native').View,
}));
jest.mock('@/lib/motion-gate', () => ({ useMotionAllowed: () => false }));

const marker = () => screen.queryByTestId('no-top-edge-blur', { includeHiddenElements: true });

it("Explore's tab row holds it", async () => {
  const pages = [{ id: 'world' as PageId, label: 'World' }];
  await render(<PageStrip tabLabel="Explore" pages={pages} activeId="world" onSelect={jest.fn()} />, { wrapper: GestureHandlerRootView });
  expect(marker()).toBeTruthy();
});

it('a segmented track holds it once it scrolls', async () => {
  const options = ['News', 'Facts'].map((label) => ({ value: label, label }));
  await render(<SegmentedControl accessibilityLabel="Pages" size="header" namesFirst testID="track" options={options} value="News" onChange={jest.fn()} availableWidth={60} />);
  expect(marker()).toBeNull();
  for (const o of options) {
    await fireEvent(screen.getAllByText(o.label, { includeHiddenElements: true })[0], 'textLayout', { nativeEvent: { lines: [{ width: 90 }] } });
  }
  expect(marker()).toBeTruthy();
});
