// The Feed bar (owner): a slim bar over the list, no box. Collapsed it says how many stories; the
// counts sentence is one tap down. Faked at the edges: reanimated, the logo, the glass, the story count.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';
import { DashboardStatsCard } from '@/components/custom/for-you/DashboardStatsCard';
import { resetStatusCard, setStatusCardExpanded } from '@/components/custom/for-you/feed-status-card';
import { addFact } from '@/lib/database/services/fact-service';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { COLORS } from '@/lib/theme/tokens';
import { initI18nEn } from '@/test/helpers';

jest.mock('react-native/Libraries/Modal/Modal', () => {
  const { View } = require('react-native');
  return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('react-native-reanimated', () => {
  const { View, Text } = require('react-native');
  const R = require('react');
  return {
    __esModule: true,
    default: { View, Text },
    Easing: { bezier: () => () => 0, linear: () => 0, inOut: () => () => 0, out: () => () => 0, in: () => () => 0, ease: () => 0, cubic: () => 0 },
    Keyframe: class { duration() { return this; } },
    FadeInDown: {},
    FadeIn: { duration() { return this; }, reduceMotion() { return this; } }, FadeOut: { duration() { return this; }, reduceMotion() { return this; } }, ReduceMotion: { Never: 'never' },
    FadeOutUp: {},
    useReducedMotion: () => true,
    useSharedValue: (v: unknown) => R.useRef({ value: v, set(n: unknown) { this.value = n; } }).current,
    useAnimatedStyle: () => ({}),
    withTiming: (v: unknown) => v,
    withRepeat: (v: unknown) => v,
    cancelAnimation: () => {},
  };
});
jest.mock('@/components/custom/MeraLogo', () => () => null);
jest.mock('@/components/ui/shimmer', () => {
  const { Text } = require('react-native');
  return { ShimmerText: ({ children }: { children: React.ReactNode }) => <Text>{children}</Text> };
});
jest.mock('@/lib/mera-protocol-toolkit/core/systemRequirements', () => ({
  checkRequirements: jest.fn(() => Promise.resolve({ supported: false })),
}));
let mockStories = 19;
let mockCounts = { articleCount: 186350, analysedCount: 57, relevantCount: 39, readCount: 0 };
jest.mock('@/lib/hooks/use-feed-counts', () => ({
  ...jest.requireActual('@/lib/hooks/use-feed-counts'),
  useFeedCounts: () => mockCounts,
}));

jest.mock('@/components/custom/for-you/use-story-counts', () => ({
  ...jest.requireActual('@/components/custom/for-you/use-story-counts'),
  useStoryCounts: () => ({ storyCount: mockStories, storyReadCount: 4 }),
}));

jest.setTimeout(60_000);

/** The bar's visuals sit under a childless labelled button, hidden from accessibility. */
const H = { includeHiddenElements: true } as const;

beforeAll(async () => {
  await initI18nEn();
  await addFact('I follow racing');
});

beforeEach(() => {
  mockStories = 19;
  useSchedulerStore.setState({ taskCurrentStatus: {} });
  mockCounts = { articleCount: 186350, analysedCount: 57, relevantCount: 39, readCount: 0 };
  useMeraProtocolStore.setState({ processingMode: ProcessingMode.Cloud });
});

afterEach(() => resetStatusCard());

it('collapsed, the bar says the story count and shows the chip, with no counts sentence', async () => {
  await render(<DashboardStatsCard testID="feed-status-card" />);
  expect(screen.getByTestId('feed-status-lead', H)).toHaveTextContent('19 stories for you');
  expect(screen.getByTestId('feed-show-toggle', H)).toBeTruthy();
  expect(screen.getByTestId('feed-status-card-toggle')).toHaveProp('accessibilityState', { expanded: false });
  // The details stay mounted but hidden from accessibility while shut.
  expect(screen.queryByText(/were published/)).toBeNull();
});

it('tapping the toggle opens the counts sentence', async () => {
  await render(<DashboardStatsCard testID="feed-status-card" />);
  await fireEvent.press(screen.getByTestId('feed-status-card-toggle'));
  expect(screen.getByTestId('feed-status-card-toggle')).toHaveProp('accessibilityState', { expanded: true });
  expect(screen.getByTestId('feed-status-counts')).toHaveTextContent(/186,350 articles were published/);
});

it('the bar has no fill, border or radius, only a hairline under it', async () => {
  await render(<DashboardStatsCard testID="feed-status-card" />);
  const style = StyleSheet.flatten(screen.getByTestId('feed-status-card', H).props.style);
  expect(style.backgroundColor).toBeUndefined();
  expect(style.borderRadius).toBeUndefined();
  expect(style.borderWidth).toBeUndefined();
  expect(style.borderBottomWidth).toBe(StyleSheet.hairlineWidth);
});

it('with nothing yet, says it cannot reach the news only once a refresh has ended', async () => {
  mockCounts = { articleCount: 0, analysedCount: 0, relevantCount: 0, readCount: 0 };
  mockStories = 0;
  await addFact('I follow racing');
  await render(<DashboardStatsCard testID="feed-status-card" />);
  await act(async () => {});
  // The normal loading state until then: neither the message nor "No stories for you yet".
  expect(screen.getByText('Updating your feed', H)).toBeTruthy();
  expect(screen.queryByTestId('feed-status-lead', H)).toBeNull();
  await act(() => useSchedulerStore.setState({ taskCurrentStatus: { 'feed-sync': 'failed' } }));
  expect(screen.getByTestId('feed-status-lead', H)).toHaveTextContent("Can't reach the news");
});

it('a refresh that never starts (sign-in failed, refreshes paused) counts as failed after a short wait', async () => {
  mockCounts = { articleCount: 0, analysedCount: 0, relevantCount: 0, readCount: 0 };
  mockStories = 0;
  await addFact('I follow racing');
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  try {
    await render(<DashboardStatsCard testID="feed-status-card" />);
    await act(async () => {});
    expect(screen.getByText('Updating your feed', H)).toBeTruthy();
    await act(() => jest.advanceTimersByTime(10_000));
    expect(screen.getByTestId('feed-status-lead', H)).toHaveTextContent("Can't reach the news");
  } finally {
    jest.useRealTimers();
  }
});

it('a stuck state keeps the bar to one short line; the full message waits in the panel', async () => {
  mockCounts = { articleCount: 0, analysedCount: 0, relevantCount: 0, readCount: 0 };
  mockStories = 0;
  useSchedulerStore.setState({ taskCurrentStatus: { 'feed-sync': 'completed' } });
  // The test database is emptied between tests; the zero states need a fact.
  await addFact('I follow racing');
  setStatusCardExpanded(true); // the panel mounts only while open
  await render(<DashboardStatsCard testID="feed-status-card" />);
  const lead = screen.getByTestId('feed-status-lead', H);
  expect(lead).toHaveProp('numberOfLines', 1);
  expect(lead).not.toHaveTextContent(/contact support/);
  // No red mark: the stuck tone is the text's ink2 alone.
  expect(screen.queryByTestId('feed-status-lead-mark', H)).toBeNull();
  expect(StyleSheet.flatten(lead.props.style).color).toBe(COLORS.dark.ink2);
  expect(screen.getByTestId('feed-status-message', H)).toHaveTextContent(/couldn't fetch any articles yet.*contact support/);
});

it('the normal line is one line too', async () => {
  await render(<DashboardStatsCard testID="feed-status-card" />);
  expect(screen.getByTestId('feed-status-lead', H)).toHaveProp('numberOfLines', 1);
  expect(screen.queryByTestId('feed-status-message', H)).toBeNull();
});

// The sentence gives way first (flex 1, one line); the chip keeps its width up to 60 % of the bar,
// and its label does not grow with the reader's text size.
it('a long sentence and the largest text leave the chip whole', async () => {
  await render(<DashboardStatsCard testID="feed-status-card" />);
  const slot = StyleSheet.flatten(screen.getByTestId('feed-bar-show', H).props.style);
  expect(slot).toMatchObject({ flexShrink: 0, maxWidth: '60%' });
  expect(screen.getByText('All', H).props).toMatchObject({ numberOfLines: 1, maxFontSizeMultiplier: 1 });
});
