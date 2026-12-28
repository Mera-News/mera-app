// The fact's own page: the fact in the header, three tabs, its stories, the next fact, and the
// routes that draw it. Faked: the section snapshots, the fact reads, the motion gate, Modal and the
// router (the store and the selector are real).
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import InterestRoute from '@/app/logged-in/app_container/feed/interest';
import FactRoute from '@/app/logged-in/app_container/feed/fact';
import PersonaArticles from '@/app/logged-in/persona-articles';
import FactPage, { useFactSort } from '@/components/custom/facts/FactPage';
import { openFactPage } from '@/components/custom/facts/open-fact-page';
import i18n from '@/lib/i18n';
import { cleanParams, ROOT_ROUTES } from '@/lib/navigation/resume-spot-core';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';
import { useForYouStore } from '@/lib/stores/for-you-store';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { useOriginalPublicationStore, usePublicationDisplayStore } from '@/lib/stores/publication-display-store';
import { useSectionVisitsStore } from '@/lib/stores/section-visits-store';
import { openChoiceMenu } from '@/test/integration/feed/nav/choice-menu-support';
import { resetReadHold, setReadHold } from '@/lib/subscription/read-hold';
import { initI18nEn } from '@/test/helpers';

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => {
  const Link = ({ children }: { children: React.ReactElement }) => children;
  Link.AppleZoom = ({ children }: { children: React.ReactElement }) => children;
  const nav = jest.requireActual('expo-router/react-navigation');
  return {
    __esModule: true,
    Link,
    router: { push: (...a: unknown[]) => mockPush(...a), replace: (...a: unknown[]) => mockReplace(...a), back: jest.fn(), canGoBack: () => true },
    useRouter: () => ({ push: jest.fn() }),
    usePathname: () => '/',
    useLocalSearchParams: () => mockParams,
    useSegments: () => [],
    useFocusEffect: () => {},
    useIsFocused: nav.useIsFocused,
    useNavigation: nav.useNavigation,
    useRoute: nav.useRoute,
  };
});
const mockSnapshots = {
  topics: new Map([
    ['t1', { factId: 'f1', weight: 0.8, highPriority: false, status: 'active' }],
    ['t2', { factId: 'f2', weight: 0.8, highPriority: false, status: 'active' }],
  ]),
  facts: new Map([
    ['f1', { weight: 1, createdAtMs: 300, statement: 'I cycle to work' }],
    ['f2', { weight: 1, createdAtMs: 100, statement: 'I sail at weekends' }],
    ['f3', { weight: 1, createdAtMs: 200, statement: 'I keep bees' }],
  ]),
  locations: new Map(),
  factStatements: new Map([
    ['f1', 'I cycle to work'],
    ['f2', 'I sail at weekends'],
    ['f3', 'I keep bees'],
  ]),
  hasTopics: true,
};
jest.mock('@/components/custom/for-you/use-section-snapshots', () => ({ useSectionSnapshots: () => (mockHoldRows ? null : mockSnapshots) }));
jest.mock('@/components/custom/for-you/locked/MeraAiRouteGate', () => ({ __esModule: true, default: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/components/custom/nav/LegacyRedirect', () => {
  const { Text } = require('react-native');
  return { PageRedirect: ({ page }: { page: string }) => <Text testID="redirect">{page}</Text> };
});
let mockStatement = 'I cycle to work';
let mockGone = false;
let mockHoldRows = false;
jest.mock('@/lib/database/services/fact-service', () => ({
  ...jest.requireActual('@/lib/database/services/fact-service'),
  observeFacts: () => require('rxjs').of([]),
  observeFact: (id: string) => require('rxjs').of(mockGone ? null : { id, statement: mockStatement, metadata: {}, topicsStatus: 'done' }),
}));
let mockTopics: Record<string, unknown>[] = [];
jest.mock('@/lib/database/services/topic-service', () => ({
  ...jest.requireActual('@/lib/database/services/topic-service'),
  observeByFact: () => require('rxjs').of(mockTopics),
}));
jest.mock('@/lib/database/services/topic-planning-service', () => ({
  generateMoreAndWait: jest.fn(),
  holdFactOnScreen: () => () => {},
  promisesRemoval: () => false,
}));
let mockNext = 'I sail at weekends';
// About you's order: newest fact first.
jest.mock('@/components/custom/you/use-hub-data', () => ({
  useHubFacts: () => [
    { id: 'f1', statement: 'I cycle to work' },
    { id: 'f3', statement: 'I keep bees' },
    { id: 'f2', statement: mockNext },
  ],
}));
const mockProps: Record<string, Record<string, unknown>> = {};
jest.mock('@/components/custom/cards/ArticleSuggestionCard', () => {
  const actual = jest.requireActual('@/components/custom/cards/ArticleSuggestionCard');
  const R = jest.requireActual('react');
  const Seen = (p: { suggestion: { _id: string } }) => {
    mockProps[p.suggestion._id] = p as unknown as Record<string, unknown>;
    return R.createElement(actual.ArticleSuggestionCard, p);
  };
  return { ...actual, ArticleSuggestionCard: Seen };
});
jest.mock('react-native/Libraries/Modal/Modal', () => {
  const { View } = require('react-native');
  return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('@/components/ui/gluestack-ui-provider', () => ({ GluestackUIProvider: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/components/custom/MeraLogo', () => () => null);
jest.mock('@/components/ui/bottom-sheet', () => ({ BottomSheet: () => null }));
jest.mock('@/components/ui/confirm-dialog', () => ({ ConfirmDialog: () => null }));
jest.mock('@/components/custom/facts/AddTopicModal', () => () => null);
jest.mock('@/components/custom/facts/FactPlacesRow', () => ({ FactPlacesRow: () => null }));

const NOW = Date.now();
const TITLES: Record<string, string> = {
  a: 'Mayor opens new cycle bridge',
  b: 'Harbour strike halts container ships',
  c: 'Bridge for bikes opened by mayor',
  d: 'Museum unveils restored painting',
  v: 'Regatta postponed by high winds',
};
const row = (id: string, ageMin: number, extra: Partial<ForYouSuggestion> = {}) =>
  ({
    _id: id,
    articleId: id,
    status: 'complete',
    relevance: 0.7,
    reason: 'You cycle this route every day.',
    title_en: TITLES[id],
    language_code: 'en',
    country_code: 'NL',
    publication_name: `Paper ${id}`,
    image_url: null,
    clusters: [],
    userTopicIds: [],
    matchedTopics: [{ topicId: 't1', text: 'cycling' }],
    factIds: ['f1'],
    firstPubDate: new Date(NOW - ageMin * 60_000).toISOString(),
    createdAt: new Date(NOW - ageMin * 60_000).toISOString(),
    ...extra,
  }) as unknown as ForYouSuggestion;
const unread = (id: string, ageMin: number) => row(id, ageMin, { status: 'unscored', relevance: 0, reason: '' } as Partial<ForYouSuggestion>);
const below = (id: string, ageMin: number) => row(id, ageMin, { relevance: 0.1, reason: '' });
const sail = { matchedTopics: [{ topicId: 't2', text: 'sailing' }], factIds: ['f2'] } as Partial<ForYouSuggestion>;
const setRows = (rows: ForYouSuggestion[]) => act(async () => useForYouStore.setState({ suggestions: rows }));
const settle = () => act(async () => void (await jest.advanceTimersByTimeAsync(50)));
const cards = () => screen.queryAllByTestId(/^card-[abcdv]$/).map((n) => n.props.testID);

async function show(el: React.ReactElement) {
  await render(<GestureHandlerRootView>{el}</GestureHandlerRootView>);
  await settle();
}
const open = (factId = 'f1') => show(<FactPage factId={factId} statement="I cycle to work" />);
// The chip's pill is hidden from screen readers.
const chip = (text: string) => screen.getByText(text, { includeHiddenElements: true });
async function pickSort(sort: 'priority' | 'newest') {
  await openChoiceMenu('fact-sort', ['priority', 'newest']);
  await act(async () => void fireEvent.press(screen.getByTestId(`fact-sort-${sort}`)));
  await settle();
}
async function toggleDiscarded() {
  await act(async () => void fireEvent.press(screen.getByTestId('fact-discarded')));
  await settle();
}
const discardedOn = () => screen.getByTestId('fact-discarded').props.accessibilityState.selected;

beforeAll(initI18nEn);
beforeEach(() => {
  mockParams = {};
  mockStatement = 'I cycle to work';
  mockGone = false;
  mockHoldRows = false;
  mockTopics = [];
  useFactSort.setState({ sort: 'priority' });
  useForYouStore.setState({ lastProcessingRunFinishedAt: null });
  for (const k of Object.keys(mockProps)) delete mockProps[k];
  useSectionVisitsStore.setState({ visits: {}, hydrated: true, hydrate: async () => {}, markVisited: () => {} });
  jest.useFakeTimers();
});
afterEach(async () => {
  await setRows([]);
  useSchedulerStore.setState({ taskLastRun: {} });
  jest.useRealTimers();
});

it('opens on Articles, from the opener and from both routes', async () => {
  openFactPage({ id: 'f1', statement: 'I cycle to work' });
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/logged-in/app_container/feed/interest', params: { factId: 'f1', statement: 'I cycle to work' } });
  await setRows([row('a', 5)]);
  for (const Route of [InterestRoute, FactRoute]) {
    mockParams = { factId: 'f1', statement: 'I cycle to work' };
    await show(<Route />);
    expect(screen.getByTestId('fact-tabs-articles').props.accessibilityState).toMatchObject({ checked: true });
    expect(cards()).toEqual(['card-a']);
    await screen.unmount();
  }
});

it('a headline section link lands on the Feed', async () => {
  mockParams = { factId: 'headline-global', statement: 'Top headlines' };
  await show(<InterestRoute />);
  expect(screen.getByTestId('redirect')).toHaveTextContent('feed');
});

it('View original beside the menu names a story\'s publication as it names itself', async () => {
  usePublicationDisplayStore.setState({ names: { 'Paper a': 'Paper a, Shown' } });
  useOriginalPublicationStore.setState({ names: { 'Paper a': 'Paper a, Own' } });
  await setRows([row('a', 5)]);
  await open();
  await act(async () => void fireEvent.press(screen.getByTestId('original-toggle')));
  expect(screen.getAllByText(/Paper a, Own/, { includeHiddenElements: true }).length).toBeGreaterThan(0);
  expect(screen.queryByText(/Paper a, Shown/, { includeHiddenElements: true })).toBeNull();
});

it('shows a long fact whole in the header', async () => {
  mockStatement = 'I cycle to work every day of the week along the river and back again after dark in winter';
  await setRows([row('a', 5)]);
  await open();
  const title = screen.getByText(mockStatement);
  expect(title.props.numberOfLines).toBeUndefined();
  expect(screen.queryByText(/last 48 hours/)).toBeNull();
});

it('opens on the stories that matter; discarded ones wait behind the toggle, which shows only them and goes back', async () => {
  await setRows([row('a', 5), below('d', 10), row('b', 20)]);
  await open();
  expect(cards()).toEqual(['card-a', 'card-b']);
  expect(screen.getByText('Articles 2')).toBeTruthy();
  expect(chip('By priority')).toBeTruthy();
  expect(discardedOn()).toBe(false);
  expect(screen.getByTestId('fact-reach')).toHaveTextContent(/^2 articles · updated /);
  await toggleDiscarded();
  expect(discardedOn()).toBe(true);
  expect(cards()).toEqual(['card-d']);
  expect(screen.getByTestId('fact-reach')).toHaveTextContent(/^1 article · updated /);
  expect(screen.queryByTestId('fact-sort', { includeHiddenElements: true })).toBeNull();
  await toggleDiscarded();
  expect(cards()).toEqual(['card-a', 'card-b']);
});

describe('order and stories Mera has not read', () => {
  it('by priority the band leads and the unread come last; newest first goes by date', async () => {
    await setRows([unread('c', 1), row('a', 5, { relevance: 0.45 }), row('b', 20, { relevance: 0.9 })]);
    await open();
    expect(cards()).toEqual(['card-b', 'card-a', 'card-c']);
    await pickSort('newest');
    expect(cards()).toEqual(['card-c', 'card-a', 'card-b']);
  });

  it('while reading is used up the line says why, with the number below by priority only', async () => {
    await act(() => setReadHold({ resetAt: Date.now() + 3_600_000 }));
    await setRows([row('a', 5), unread('c', 7)]);
    await open();
    const line = () => screen.getByTestId('fact-feed-hold-line');
    expect(line()).toHaveTextContent(/1 article below is still unread/);
    await pickSort('newest');
    expect(line()).toHaveTextContent(/^Mera has used today's reading\. Mera reads again/);
    await toggleDiscarded();
    expect(screen.queryByTestId('fact-feed-hold-line')).toBeNull();
    // The card's words for a fact with unread stories on hold.
    expect(screen.getByTestId('fact-reach')).toHaveTextContent(/^Mera reads again at [^.]+$/);
    await act(() => resetReadHold());
  });
});

it("the line says the fact card's words while Mera works on it, and returns after", async () => {
  const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => {});
  await setRows([row('a', 5), unread('c', 7)]);
  await open();
  const reach = () => screen.getByTestId('fact-reach');
  expect(reach()).toHaveTextContent(/^2 articles/);
  // A live run that is reading this fact's unread article.
  const scoring = (on: boolean) =>
    act(async () =>
      useForYouStore.setState({
        relevanceRun: on ? { runKey: 'r1', total: new Set(['c']), known: new Set<string>(), reading: new Set(['c']) } : null,
      }),
    );
  await scoring(true);
  expect(reach()).toHaveTextContent(i18n.t('onboarding.v2.news.reading'));
  // The line's sheet, and the unread row's.
  expect(screen.getAllByTestId('state-glyph-sheet', { includeHiddenElements: true }).length).toBeGreaterThan(1);
  await scoring(false);
  expect(reach()).toHaveTextContent(/^2 articles/);
  await scoring(true);
  expect(spoken.mock.calls).toEqual([[i18n.t('onboarding.v2.news.reading'), { queue: true }]]);
  await scoring(false);
  spoken.mockRestore();
});

it("a topic's row counts the stories Articles counts, never the discarded ones", async () => {
  mockTopics = [{ id: 't1', text: 'cycling', status: 'active', weight: 1 }];
  await setRows([row('a', 5), below('d', 10), row('b', 20)]);
  await open();
  expect(screen.getByText('Articles 2')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('fact-tabs-topics'));
  expect(screen.getByText('2 stories')).toBeTruthy();
  await setRows([below('d', 10)]);
  expect(screen.getByText('0 stories')).toBeTruthy();
});

describe("a topic's own list", () => {
  // `v` matched the same words under the sailing fact; `a` and `c` are copies of one story.
  const sameWords = { matchedTopics: [{ topicId: 't2', text: 'Cycling' }], factIds: ['f2'] } as Partial<ForYouSuggestion>;
  const stories = () => [row('a', 5, { storyKey: 's1' }), row('c', 8, { storyKey: 's1' }), below('d', 10), row('b', 20), row('v', 30, sameWords)];
  const titles = () => Object.keys(TITLES).filter((id) => screen.queryByText(TITLES[id]));

  it('holds the stories its row counts, one card each: none discarded, none of another fact', async () => {
    mockTopics = [{ id: 't1', text: 'cycling', status: 'active', weight: 1 }];
    await setRows(stories());
    await open();
    // One card for the two copies: the front the Articles tab draws.
    expect(cards()).toEqual(['card-c', 'card-b']);
    await fireEvent.press(screen.getByTestId('fact-tabs-topics'));
    expect(screen.getByText('2 stories')).toBeTruthy();
    mockPush.mockClear();
    await fireEvent.press(screen.getByTestId('fact-topic-t1'));
    const { pathname, params } = mockPush.mock.calls[0][0];
    expect(pathname).toBe('/logged-in/persona-articles');
    await screen.unmount();
    // The resume spot keeps every param the list needs.
    expect(cleanParams(ROOT_ROUTES['persona-articles'], params)).toEqual(params);
    mockParams = params;
    await show(<PersonaArticles />);
    expect(titles()).toEqual(['b', 'c']);
  });

  it('opened from an older spot, which names no fact, holds the relevant stories of every fact with that topic', async () => {
    mockParams = { topicTexts: JSON.stringify(['cycling']) };
    await setRows(stories());
    await show(<PersonaArticles />);
    expect(titles()).toEqual(['b', 'c', 'v']);
  });

  it('with only discarded stories it says there are none', async () => {
    mockParams = { topicTexts: JSON.stringify(['cycling']), factId: 'f1', topicId: 't1' };
    await setRows([below('d', 10)]);
    await show(<PersonaArticles />);
    expect(titles()).toEqual([]);
    expect(screen.getByText(i18n.t('sources.noArticlesFound'))).toBeTruthy();
  });
});

it('marks what arrived since the last visit, never a discarded one', async () => {
  useSectionVisitsStore.setState({ visits: { f1: NOW - 3 * 3_600_000 } });
  await setRows([row('a', 5), below('d', 10), row('b', 600)]);
  await open();
  expect(mockProps.a.isNew).toBe(true);
  expect(mockProps.b.isNew).toBe(false);
  await toggleDiscarded();
  expect(mockProps.d.isNew).toBe(false);
});

it('a story that falls below the bar leaves in place, then counts as discarded', async () => {
  await setRows([row('a', 5), row('b', 10)]);
  await open();
  await setRows([row('a', 5), below('b', 10)]);
  expect(screen.getByTestId('fact-feed-leaving', { includeHiddenElements: true })).toBeTruthy();
  await act(async () => void (await jest.advanceTimersByTimeAsync(1800)));
  expect(screen.queryByTestId('fact-feed-leaving', { includeHiddenElements: true })).toBeNull();
  expect(cards()).toEqual(['card-a']);
  await toggleDiscarded();
  expect(cards()).toEqual(['card-b']);
});

it('with every story discarded it says there are no stories, and the toggle still reaches them', async () => {
  await setRows([below('d', 10)]);
  await open();
  expect(screen.getByText('No stories for this fact in the last 48 hours yet.')).toBeTruthy();
  expect(screen.queryByTestId('fact-reach')).toBeNull();
  await toggleDiscarded();
  expect(cards()).toEqual(['card-d']);
});

it("Next goes once to the next fact in About you's order that has stories, replacing this page", async () => {
  await setRows([row('a', 5), row('v', 5, sail)]);
  await open();
  mockPush.mockClear();
  await fireEvent.press(screen.getByTestId('fact-next-interest'));
  expect(mockReplace).toHaveBeenCalledWith({
    pathname: '/logged-in/app_container/feed/interest',
    params: { factId: 'f2', statement: 'I sail at weekends', via: 'next' },
  });
  expect(mockPush).not.toHaveBeenCalled();
});

it('the last fact has no Next row', async () => {
  await setRows([row('a', 5), row('v', 5, sail)]);
  await open('f2');
  expect(cards()).toEqual(['card-v']);
  expect(screen.queryByTestId('fact-next-interest')).toBeNull();
  expect(screen.queryByTestId('fact-back-to-feed')).toBeNull();
});

it('Topics and Config each hold their own rows', async () => {
  await setRows([row('a', 5)]);
  await open();
  expect(screen.queryByTestId('fact-feed-level-toggle')).toBeNull();
  expect(screen.queryByTestId('fact-topics-auto')).toBeNull();
  await fireEvent.press(screen.getByTestId('fact-tabs-topics'));
  expect(screen.getByTestId('fact-topics-auto')).toBeTruthy();
  expect(screen.getByTestId('fact-add-topic')).toBeTruthy();
  expect(screen.queryByTestId('fact-feed-level-toggle')).toBeNull();
  expect(cards()).toEqual([]);
  await fireEvent.press(screen.getByTestId('fact-tabs-config'));
  expect(screen.getByTestId('fact-feed-level-toggle')).toBeTruthy();
  expect(screen.getByTestId('fact-start-row')).toBeTruthy();
  expect(screen.getByTestId('fact-end-row')).toBeTruthy();
  expect(screen.queryByTestId('fact-add-topic')).toBeNull();
});

it('a fact that no longer exists still draws its page, with the title it was opened with', async () => {
  mockGone = true;
  await open('gone');
  expect(screen.getByText('I cycle to work')).toBeTruthy();
  expect(screen.queryByText(/0 articles/, { includeHiddenElements: true })).toBeNull();
});

it('shows no numbers before the rows are read', async () => {
  mockHoldRows = true;
  await setRows([row('a', 5)]);
  await open();
  expect(screen.getByText('Articles')).toBeTruthy();
  expect(screen.queryByTestId('fact-reach')).toBeNull();
  expect(screen.queryByTestId('fact-sort', { includeHiddenElements: true })).toBeNull();
  expect(screen.queryByTestId('fact-discarded')).toBeNull();
});

it('an old quiet fact says there are no stories, with no zero line or chip', async () => {
  useForYouStore.setState({ lastProcessingRunFinishedAt: NOW });
  useSchedulerStore.setState({ taskLastRun: { 'feed-sync': NOW } });
  await open();
  expect(screen.getByText('No stories for this fact in the last 48 hours yet.')).toBeTruthy();
  expect(screen.queryByTestId('fact-reach')).toBeNull();
  expect(screen.queryByTestId('fact-sort', { includeHiddenElements: true })).toBeNull();
  expect(screen.queryByTestId('fact-discarded')).toBeNull();
});

it('the toggle stays while it is on, even with nothing left', async () => {
  await setRows([below('d', 10)]);
  await open();
  await toggleDiscarded();
  await setRows([]);
  await act(async () => void (await jest.advanceTimersByTimeAsync(1800)));
  expect(discardedOn()).toBe(true);
  expect(screen.getByTestId('fact-discarded-empty')).toBeTruthy();
});

it('the Next row names the fact by its first part', async () => {
  mockNext = 'I sail at weekends; a small boat';
  await setRows([row('a', 5), row('v', 5, sail)]);
  await open();
  expect(screen.getByTestId('fact-next-interest')).toHaveTextContent(/I sail at weekends/);
  expect(screen.queryByText(/a small boat/)).toBeNull();
  mockNext = 'I sail at weekends';
});
