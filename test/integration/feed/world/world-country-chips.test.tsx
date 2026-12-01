// World's page row is a row of country chips (canvas board 35-app-world):
// every page is an outlined chip, the open one filled in ink. A restyle to
// text tabs once took the chips away on World too.
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import PageStrip, { segmentWidth } from '@/components/custom/nav/PageStrip';
import type { PageId } from '@/components/custom/nav/page-registry';
import { useColors } from '@/lib/theme/tokens';

jest.mock('react-native-reanimated', () => {
  const { View, ScrollView } = require('react-native');
  const React = require('react');
  return {
    __esModule: true,
    default: { View, ScrollView },
    useAnimatedRef: () => React.useRef(null),
    useSharedValue: (v: unknown) => React.useRef({ value: v }).current,
    useAnimatedStyle: () => ({}),
    useAnimatedScrollHandler: () => () => {},
  };
});
// PageStrip reads only the track height from it; the control's animations need a native runtime.
jest.mock('@/components/ui/segmented-control', () => ({ HEADER_TRACK_HEIGHT: 46 }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

const PAGES = [
  { id: 'world' as PageId, label: 'World' },
  { id: 'country:NL' as PageId, label: 'Netherlands', flagAlpha2: 'NL' },
  { id: 'country:IN' as PageId, label: 'India', flagAlpha2: 'IN' },
];

function chipStyle(id: string) {
  return StyleSheet.flatten(
    screen.getByTestId(`page-pill-${id}-chip`, { includeHiddenElements: true }).props.style,
  );
}

it('World renders the country chips: outlined, the open one filled in ink', async () => {
  let colors!: ReturnType<typeof useColors>;
  const Probe = () => {
    colors = useColors();
    return null;
  };
  await render(
    <>
      <Probe />
      <PageStrip
        tabLabel="World"
        title="World"
        pages={PAGES}
        activeId={'country:NL' as PageId}
        onSelect={() => {}}
      />
    </>,
  );

  for (const p of PAGES) {
    const chip = screen.getByTestId(`page-pill-${p.id}-chip`, { includeHiddenElements: true });
    expect(
      within(chip).getAllByText(p.label, { includeHiddenElements: true }).length,
    ).toBeGreaterThan(0);
    const s = chipStyle(p.id);
    expect(s.borderWidth).toBe(1);
    expect(s.borderRadius).toBeGreaterThan(0);
  }
  expect(chipStyle('country:NL')).toMatchObject({
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  });
  expect(chipStyle('world')).toMatchObject({ borderColor: colors.line });
  expect(chipStyle('world').backgroundColor ?? 'transparent').toBe('transparent');
});

it('Feed, Library and You are a button group: every segment as wide as the widest label', async () => {
  const tabs = [
    { id: 'feed' as PageId, label: 'Feed' },
    { id: 'stories' as PageId, label: 'Stories' },
    { id: 'notifications' as PageId, label: 'Notifications' },
  ];
  await render(<PageStrip tabLabel="Feed" variant="segmented" pages={tabs} activeId={'feed' as PageId} onSelect={() => {}} />);
  const widths = { feed: 34, stories: 56, notifications: 104 };
  for (const [id, width] of Object.entries(widths))
    await fireEvent(screen.getByTestId(`page-pill-${id}-width`, { includeHiddenElements: true }), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width, height: 0 } },
    });
  const seg = tabs.map((t) => chipStyle(t.id).width);
  expect(new Set(seg).size).toBe(1);
  expect(seg[0]).toBe(104 + 32);
});

it('a segment never passes its equal share of the row', () => {
  expect(segmentWidth(104, 0, 3)).toBe(136);
  expect(segmentWidth(104, 330, 3)).toBe(Math.floor((330 - 6) / 3));
  expect(segmentWidth(40, 330, 2)).toBe(72);
  expect(segmentWidth(0, 330, 3)).toBeUndefined();
});
