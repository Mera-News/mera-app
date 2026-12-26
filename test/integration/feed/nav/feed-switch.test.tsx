// The For you tab's Feed / Profile switch: the small centred track, an icon before each name.
import { render } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import FeedPages from '@/components/custom/feed/FeedPages';
import { HEADER_TRACK_HEIGHT, SegmentedControl } from '@/components/ui/segmented-control';
import { initI18nEn } from '@/test/helpers';

const mockTabPages = jest.fn((_props: Record<string, unknown>) => null);
jest.mock('@/components/custom/nav/TabPages', () => ({ __esModule: true, default: (p: Record<string, unknown>) => mockTabPages(p) }));
jest.mock('@/lib/subscription/use-mera-ai', () => ({ useMeraAi: () => 'on' }));
jest.mock('expo-router', () => ({ ...jest.requireActual('expo-router/react-navigation'), router: {}, useIsFocused: () => true }));

beforeAll(initI18nEn);

it('is the centred track, not the full-width one, with the two icons', async () => {
    await render(<FeedPages />);
    const props = mockTabPages.mock.calls[mockTabPages.mock.calls.length - 1][0];
    expect(props.fullWidth).toBeFalsy();
    expect((props.pages as { id: string; icon: string }[]).map((p) => [p.id, p.icon])).toEqual([
        ['feed', 'newspaper'],
        ['profile', 'person-outline'],
    ]);
});

// The Library's switch is the same control.
it('each tab of a header switch takes a 44pt tap, inside the track, which stays its height', async () => {
    const view = await render(
        <SegmentedControl size="header" testID="t" accessibilityLabel="x" value="a" onChange={() => undefined} options={[{ value: 'a', label: 'A' }]} />,
    );
    const option = StyleSheet.flatten(view.getByTestId('t-a').parent!.props.style);
    expect(option.height).toBeGreaterThanOrEqual(44);
    expect((option.height as number) + 2 * (option.marginVertical as number)).toBe(38);
    // Padding and border hold the overhang, so no parent clips it and nothing outside is covered.
    expect(option.height).toBeLessThanOrEqual(HEADER_TRACK_HEIGHT);
});
