// World's page row is a row of country chips (canvas board 35-app-world):
// every page is an outlined chip, the open one filled in ink. A restyle to
// text tabs once took the chips away on World too.
import { render, screen, within } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import PageStrip from '@/components/custom/nav/PageStrip';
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

