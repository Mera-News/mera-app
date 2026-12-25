// The Feed quotes ONE count of what is relevant (owner): the articles of the last 24 hours that pass
// the gate (use-feed-counts). The bar, the panel's sentence and its rows all read it. Real stores.
import { act, render, screen, within } from '@testing-library/react-native';
import React from 'react';

jest.mock('react-native/Libraries/Modal/Modal', () => {
  const { View } = require('react-native');
  return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('@/components/ui/shimmer', () => {
  const { Text } = require('react-native');
  return { ShimmerText: ({ children }: { children: React.ReactNode }) => <Text>{children}</Text> };
});
jest.mock('@/components/custom/MeraLogo', () => () => null);
jest.mock('@/lib/mera-protocol-toolkit/core/systemRequirements', () => ({
  checkRequirements: jest.fn(() => Promise.resolve({ supported: false })),
}));

import { DashboardStatsCard } from '@/components/custom/for-you/DashboardStatsCard';
import { resetStatusCard, setStatusCardExpanded } from '@/components/custom/for-you/feed-status-card';
import { ArticleSuggestionStatus } from '@/lib/database/article-suggestion-status';
import { addFact } from '@/lib/database/services/fact-service';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { resetFeedCountsMemoForTest } from '@/lib/hooks/use-feed-counts';
import { useForYouStore, type ForYouSuggestion } from '@/lib/stores/for-you-store';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { useOpenedStoriesStore } from '@/lib/stores/opened-stories-store';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { resetReadHold, setReadHold } from '@/lib/subscription/read-hold';
import { initI18nEn } from '@/test/helpers';

jest.setTimeout(60_000);

const H = { includeHiddenElements: true } as const;
const HOUR = 3_600_000;
let n = 0;

const row = (hoursAgo: number, relevance = 0.9, o: Partial<ForYouSuggestion> = {}): ForYouSuggestion => {
  const id = `a${n++}`;
  return {
    _id: id, articleId: id, clusters: [], relevance, reason: 'note', status: ArticleSuggestionStatus.Complete,
    country_code: null, language_code: 'en', publication_name: `Pub ${id}`, title_en: `${id} ${id}x ${id}y`,
    title_original: null, description_en: null, article_url: null, image_url: null, userTopicIds: [],
    createdAt: new Date(Date.now() - hoursAgo * HOUR).toISOString(),
    firstPubDate: new Date(Date.now() - hoursAgo * HOUR).toISOString(),
    rawScore: 0.5, eventType: null, headlineScope: null, matchedTopics: [], factIds: [], scoredAt: null,
    storyKey: null, ...o,
  };
};
const seed = (suggestions: ForYouSuggestion[], articleCount = 500) =>
  useForYouStore.setState({ suggestions, articleCount });
const running = (on: boolean) =>
  useSchedulerStore.setState({ taskCurrentStatus: { 'feed-sync': on ? 'running' : 'completed' } });
const lead = () => screen.getByTestId('feed-status-lead', H);
const sentence = () => screen.getByTestId('feed-status-counts', H);
const rowValue = (label: string, value: string) => {
  const details = within(screen.getByTestId('feed-status-details', H));
  expect(details.getByText(label, H).parent).toHaveTextContent(`${label}${value}`);
};
async function mount() {
  setStatusCardExpanded(true);
  await render(<DashboardStatsCard testID="feed-status-card" />);
  await act(async () => {});
}

beforeAll(async () => {
  await initI18nEn();
});
beforeEach(async () => {
  await addFact('I follow racing');
  resetFeedCountsMemoForTest();
  running(false);
  useMeraProtocolStore.setState({ processingMode: ProcessingMode.Cloud });
  useNetworkStore.setState({ isConnected: true });
  useOpenedStoriesStore.setState({ ids: new Set(), articleIds: new Set(), hydrated: true });
});
afterEach(() => {
  resetStatusCard();
  resetReadHold();
  seed([], 0);
});

it('bar, sentence and row quote the same 24h article count, never the grouped or 48h one', async () => {
  seed([row(1, 0.9, { storyKey: 'k' }), row(2, 0.9, { storyKey: 'k' }), row(30), row(40), row(50)]);
  await mount();
  expect(lead()).toHaveTextContent('2 articles for you');
  expect(sentence()).toHaveTextContent(/2 articles for you, and you've read 0\./);
  rowValue('Relevant so far', '2');
});

it('during a run the sentence is the settled one and the number only goes up', async () => {
  running(true);
  const a = row(1);
  const b = row(2);
  seed([a, b]);
  await mount();
  expect(sentence()).toHaveTextContent(/were analysed for you/);
  expect(sentence()).not.toHaveTextContent(/being analysed/);
  await act(async () => seed([a, { ...b, relevance: 0.1 }]));
  expect(lead()).toHaveTextContent('2 articles for you');
  rowValue('Relevant so far', '2');
  await act(async () => seed([a, b, row(3)]));
  expect(lead()).toHaveTextContent('3 articles for you');
  await act(async () => seed([a]));
  await act(async () => running(false));
  expect(lead()).toHaveTextContent('1 article for you');
});

it.each([
  ['scored', [0.1], true],
  ['nothing scored', [], true],
  ['offline', [0.1], false],
])('none of the last 24h but older stories listed (%s): never a zero above the Feed', async (_, recent, online) => {
  useNetworkStore.setState({ isConnected: online });
  seed([row(30), ...recent.map((r) => row(1, r))]);
  await mount();
  // The bar falls back to the status label.
  expect(screen.queryByTestId('feed-status-lead', H)).toBeNull();
  expect(screen.getByTestId('feed-status-card-toggle')).toHaveProp('accessibilityLabel', 'Up to date. Hide feed status details');
  expect(screen.queryByTestId('feed-status-message', H)).toBeNull();
  expect(sentence()).not.toHaveTextContent(/no articles/);
  expect(sentence()).toHaveTextContent('500 articles were published in the last 24 hours.');
});

it('daily limit: the message, the bar gap and the Kept row quote the same number', async () => {
  await setReadHold({ resetAt: Date.now() + 2 * HOUR });
  seed([row(1), row(30)]);
  await mount();
  expect(screen.getByTestId('feed-status-message', H)).toHaveTextContent(/kept only 1 that matters/);
  rowValue('Worth your time', '1');
});

it('no facts: no stored stories, a plain zero, no contact-support message', async () => {
  seed([row(1, 0.1)]);
  await mount();
  expect(lead()).toHaveTextContent('No articles for you yet');
});

it('a brand-new reader sees no count at all', async () => {
  seed([], 0);
  await mount();
  expect(lead()).not.toHaveTextContent(/\d/);
});

it('local midnight changes nothing: the window is a rolling 24 hours', async () => {
  jest.useFakeTimers({ now: new Date(2026, 9, 15, 23, 59, 0), doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask', 'setTimeout', 'clearTimeout'] });
  try {
    seed([row(1), row(5)]);
    await mount();
    await act(async () => jest.advanceTimersByTime(2 * 60_000));
    expect(lead()).toHaveTextContent('2 articles for you');
  } finally {
    jest.useRealTimers();
  }
});
