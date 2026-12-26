// The setup chips row: × inside each removable chip, and no top row when there is nothing to put in it.
// Without the prop the row is today's.
import { fireEvent, render as bareRender, screen } from '@testing-library/react-native';
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StyleSheet } from 'react-native';

import PageStrip from '@/components/custom/nav/PageStrip';
import type { PageId } from '@/components/custom/nav/page-registry';

// The strip always holds a gesture detector, which needs a root, as the app gives it.
const render = (el: React.ReactElement) => bareRender(el, { wrapper: GestureHandlerRootView });

jest.mock('@/lib/motion-gate', () => ({ useMotionAllowed: () => false }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { name?: string; label?: string }) => (o?.name ? `Remove ${o.name}` : (o?.label ?? k)) }),
}));

const pages = [
  { id: 'country:NL' as PageId, label: 'Netherlands', flagAlpha2: 'NL' },
  { id: 'world' as PageId, label: 'World' },
];
const onSelect = jest.fn();
const onRemovePill = jest.fn();
const strip = (inlineRemove?: boolean) => (
  <PageStrip
    tabLabel="Explore"
    pages={pages}
    activeId={'world'}
    onSelect={onSelect}
    removable={(id) => id !== 'world'}
    onRemovePill={onRemovePill}
    inlineRemove={inlineRemove}
  />
);

it('shows × beside the chip button, not on World, and each presses its own', async () => {
  await render(strip(true));
  const x = screen.getByLabelText('Remove Netherlands');
  expect(x.props.testID).toBe('page-pill-country:NL-remove');
  expect(StyleSheet.flatten(x.props.style)).toMatchObject({ width: 36, top: 0, bottom: 0, end: 0 });
  expect(screen.queryByTestId('page-pill-world-remove')).toBeNull();
  const chip = screen.getByTestId('page-pill-country:NL');
  expect(StyleSheet.flatten(chip.props.style)).toMatchObject({ end: 36 });
  expect(chip.props.accessibilityActions).toEqual([{ name: 'remove', label: 'Remove Netherlands' }]);

  await fireEvent.press(x);
  expect(onRemovePill).toHaveBeenCalledWith('country:NL');
  expect(onSelect).not.toHaveBeenCalled();
  await fireEvent.press(chip);
  expect(onSelect).toHaveBeenCalledWith('country:NL');
  // No title and no search: the chips are the first thing.
  expect(screen.queryByTestId('page-strip-title')).toBeNull();
});

it('without the prop there is no × until a long press asks for it', async () => {
  await render(strip());
  expect(screen.queryByTestId('page-pill-country:NL-remove')).toBeNull();
});
