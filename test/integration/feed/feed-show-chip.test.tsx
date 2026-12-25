// The Feed is one list, and Show (All, Mera's picks, Not read by Mera) is a chip on its bar. A reader
// who had the sectioned view stored opens on that one list, with Show as they left it and nothing written.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import FeedPage from '@/components/custom/feed/FeedPage';
import FeedShowChip from '@/components/custom/feed/FeedShowChip';
import {
  loadFeedViewPrefs,
  resetFeedViewPrefs,
  setFeedShowCounts,
  useFeedViewPrefs,
} from '@/components/custom/feed/feed-view-prefs';
import { reportSurface, resetCurrentSurface } from '@/components/custom/nav/current-surface';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { initI18nEn } from '@/test/helpers';

import { openChoiceMenu } from './nav/choice-menu-support';

jest.mock('react-native/Libraries/Modal/Modal', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated/mock');
  const R = jest.requireActual('react');
  return {
    ...actual,
    useSharedValue: (init: unknown) => R.useState(() => actual.useSharedValue(init))[0],
    ReduceMotion: { Never: 'never' },
    withTiming: (to: number, _config: unknown, end?: (finished: boolean) => void) => {
      end?.(true);
      return to;
    },
  };
});
jest.mock('@/components/custom/feed/FeedScreen', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: () => <View testID="feed-screen" /> };
});

jest.mock('expo-router', () => ({
  ...jest.requireActual('expo-router/react-navigation'),
  useIsFocused: () => true,
  useFocusEffect: () => {},
}));

const COUNTS = { all: { n: 68 }, picks: { n: 12 }, unread: { n: 0 } };
const HIDDEN = { includeHiddenElements: true };
const label = () => screen.getByTestId('feed-show-toggle').props.accessibilityLabel;

beforeAll(initI18nEn);
beforeEach(async () => {
  resetFeedViewPrefs();
  resetCurrentSurface();
  setFeedShowCounts(null);
  await act(() => reportSurface('feed'));
});

describe('stored choices', () => {
  it('a stored sectioned view opens the one Feed, and nothing is written', async () => {
    await setSetting('feed_view', 'sectioned');
    await loadFeedViewPrefs();
    await render(<FeedPage active header={{} as never} />);
    expect(screen.getByTestId('feed-screen')).toBeTruthy();
    expect(await getSetting('feed_view')).toBe('sectioned');
    expect(await getSetting('feed_show')).toBeFalsy();
    expect(useFeedViewPrefs.getState()).not.toHaveProperty('view');
  });

  it.each([null, 'sectioned'])("stored Mera's picks (view %s): picks are on and the chip says so", async (view) => {
    if (view) await setSetting('feed_view', view);
    await setSetting('feed_show', 'picks');
    await loadFeedViewPrefs();
    await render(<FeedShowChip />);
    expect(useFeedViewPrefs.getState().show).toBe('picks');
    expect(screen.getByText("Mera's picks", HIDDEN)).toBeTruthy();
    expect(label()).toBe("Showing Mera's picks");
  });
});

describe('the chip', () => {
  it('dec22 P237: says each choice with no number, on the chip and in the menu', async () => {
    setFeedShowCounts({ ...COUNTS, unread: { n: 4 } });
    await render(<FeedShowChip />);
    expect(screen.getByText('All', HIDDEN)).toBeTruthy();
    expect(label()).toBe('Showing All');
    await openChoiceMenu('feed-show', ['all', 'picks', 'unread']);
    expect(screen.getByTestId('feed-show-picks').props.accessibilityLabel).toBe("Mera's picks");
    expect(screen.getByTestId('feed-show-unread').props.accessibilityLabel).toBe('Not read by Mera');
    expect(screen.queryByText(/\d/, HIDDEN)).toBeNull();
  });

  it('offers Not read by Mera only while it holds a story, and never Discarded', async () => {
    setFeedShowCounts({ ...COUNTS, discarded: { n: 3 } });
    const view = await render(<FeedShowChip />);
    await openChoiceMenu('feed-show', ['all', 'picks']);
    expect(screen.queryByTestId('feed-show-unread')).toBeNull();
    expect(screen.queryByTestId('feed-show-discarded')).toBeNull();
    await view.unmount();

    setFeedShowCounts({ ...COUNTS, unread: { n: 4 } });
    await render(<FeedShowChip />);
    await openChoiceMenu('feed-show', ['all', 'picks', 'unread']);
    expect(screen.getByTestId('feed-show-unread')).toBeTruthy();
  });

  it('a pick changes the choice and keeps it', async () => {
    setFeedShowCounts(COUNTS);
    await render(<FeedShowChip />);
    await openChoiceMenu('feed-show', ['all', 'picks']);
    await act(async () => void (await fireEvent.press(screen.getByTestId('feed-show-picks'))));
    expect(useFeedViewPrefs.getState().show).toBe('picks');
    expect(await getSetting('feed_show')).toBe('picks');
  });

  it('takes no touch while the reader is on another page', async () => {
    await act(() => reportSurface('world'));
    await render(<FeedShowChip />);
    const slot = screen.getByTestId('feed-show-slot', HIDDEN);
    expect(slot.props.pointerEvents).toBe('none');
    expect(slot.props.accessibilityElementsHidden).toBe(true);
  });
});
