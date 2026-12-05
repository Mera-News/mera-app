// The fact screen lists every fetched story: unread ones with the not-read line, a story that falls below
// Mera's bar keeps its place a second with its chip and then leaves for the collapsed Discarded section.
// Faked: the section snapshots, the reading hold and the motion gate (the store and the selector are real).
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import FactFeedScreen from '@/components/custom/for-you/FactFeedScreen';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';
import { useForYouStore } from '@/lib/stores/for-you-store';
import { initI18nEn } from '@/test/helpers';

let mockMotion = true;
jest.mock('@/lib/motion-gate', () => ({ ...jest.requireActual('@/lib/motion-gate'), useMotionAllowed: () => mockMotion }));
let mockHeld: { held: boolean; resetAt: number | null } = { held: false, resetAt: null };
jest.mock('@/components/custom/cards/use-read-held', () => ({ useReadHeld: () => mockHeld }));
// One object for every call, as the real hook holds its snapshot between changes. Two facts, so a story
// can move from one to the other and the Next footer has somewhere to go.
const mockSnapshots = {
  topics: new Map([
    ['t1', { factId: 'f1', weight: 0.8, highPriority: false, status: 'active' }],
    ['t2', { factId: 'f2', weight: 0.8, highPriority: false, status: 'active' }],
  ]),
  facts: new Map([
    ['f1', { weight: 1, createdAtMs: 100, statement: 'I cycle to work' }],
    ['f2', { weight: 1, createdAtMs: 200, statement: 'I sail at weekends' }],
  ]),
  locations: new Map(),
  factStatements: new Map([
    ['f1', 'I cycle to work'],
    ['f2', 'I sail at weekends'],
  ]),
  hasTopics: true,
};
jest.mock('@/components/custom/for-you/use-section-snapshots', () => ({ useSectionSnapshots: () => mockSnapshots }));
// The real card, counting its mounts and keeping its last props per article.
const mockMounts: Record<string, number> = {};
const mockProps: Record<string, Record<string, unknown>> = {};
jest.mock('@/components/custom/cards/ArticleSuggestionCard', () => {
  const actual = jest.requireActual('@/components/custom/cards/ArticleSuggestionCard');
  const R = jest.requireActual('react');
  const Counted = (p: { suggestion: { _id: string } }) => {
    const id = p.suggestion._id;
    mockProps[id] = p as unknown as Record<string, unknown>;
    R.useEffect(() => {
      mockMounts[id] = (mockMounts[id] ?? 0) + 1;
    }, []);
    return R.createElement(actual.ArticleSuggestionCard, p);
  };
  return { ...actual, ArticleSuggestionCard: Counted };
});
// The integration setup's expo-router plus Link (the card's zoom) as a pass-through.
jest.mock('expo-router', () => {
  const Link = ({ children }: { children: React.ReactElement }) => children;
  Link.AppleZoom = ({ children }: { children: React.ReactElement }) => children;
  const nav = jest.requireActual('expo-router/react-navigation');
  return {
    __esModule: true,
    Link,
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
    useRouter: () => ({ push: jest.fn() }),
    usePathname: () => '/',
    useLocalSearchParams: () => ({}),
    useSegments: () => [],
    useFocusEffect: () => {},
    useIsFocused: nav.useIsFocused,
    useNavigation: nav.useNavigation,
    useRoute: nav.useRoute,
  };
});
// A leaving row that never mounts its animation (a virtualised row off screen): passes children through.
let mockLeavingInert = false;
jest.mock('@/components/custom/for-you/LeavingCard', () => {
  const actual = jest.requireActual('@/components/custom/for-you/LeavingCard');
  const R = jest.requireActual('react');
  const Maybe = (p: { children: React.ReactNode }) =>
    mockLeavingInert ? R.createElement(R.Fragment, null, p.children) : R.createElement(actual.default, p);
  return { ...actual, __esModule: true, default: Maybe };
});
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));

const NOW = Date.now();
const TITLES: Record<string, string> = {
  a: 'Mayor opens new cycle bridge',
  b: 'Harbour strike halts container ships',
  c: 'Parliament debates housing budget',
  d: 'Museum unveils restored painting',
  u1: 'Storm warning issued for coast',
  u2: 'Football club signs veteran striker',
  s1: 'Rail operator announces timetable change',
  old: 'Tram line closed for repairs',
  fresh: 'Airport adds night flights',
  b2: 'Harbour strike halts container ships',
  v: 'Regatta postponed by high winds',
};
const row = (id: string, ageMin: number, extra: Partial<ForYouSuggestion> = {}) =>
  ({
    _id: id,
    articleId: id,
    status: 'complete',
    relevance: 0.7,
    reason: 'You cycle this route every day.',
    // Distinct words, or the selector folds the rows into one story.
    title_en: TITLES[id] ?? `Story about ${id}`,
    title_original: null,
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
const unread = (id: string, ageMin: number, extra: Partial<ForYouSuggestion> = {}) =>
  row(id, ageMin, { status: 'unscored', relevance: 0, reason: '', ...extra });
const below = (id: string, ageMin: number, extra: Partial<ForYouSuggestion> = {}) => row(id, ageMin, { relevance: 0.1, reason: '', ...extra });
const setRows = (rows: ForYouSuggestion[]) => act(async () => useForYouStore.setState({ suggestions: rows }));
const open = () => render(<FactFeedScreen factId="f1" statement="I cycle to work" onPreviewPress={() => {}} />);

beforeAll(initI18nEn);
beforeEach(() => {
  mockMotion = true;
  mockLeavingInert = false;
  for (const k of Object.keys(mockMounts)) delete mockMounts[k];
  mockHeld = { held: false, resetAt: null };
  jest.useFakeTimers();
});
afterEach(async () => {
  await setRows([]);
  jest.useRealTimers();
});
const advance = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
// A leaving card is hidden from screen readers, so queries for it include hidden elements.
const HIDDEN = { includeHiddenElements: true };

it('lists an unread story among the scored ones, newest published first, with the not-read line', async () => {
  await setRows([row('old', 120), unread('fresh', 5)]);
  await open();
  expect(screen.getByTestId('card-fresh')).toBeTruthy();
  expect(screen.getByTestId('card-not-read')).toHaveTextContent("Mera hasn't read this yet.");
  const ids = screen.getAllByTestId(/^card-(old|fresh)$/).map((n) => n.props.testID);
  expect(ids).toEqual(['card-fresh', 'card-old']);
  expect(screen.queryByTestId('fact-feed-hold-line')).toBeNull();
});

it('says once at the top that reading is used up, counting the unread stories, and the cards say when', async () => {
  mockHeld = { held: true, resetAt: Date.now() + 3_600_000 };
  await setRows([unread('u1', 5), unread('u2', 6), row('s1', 60)]);
  await open();
  expect(screen.getByTestId('fact-feed-hold-line')).toHaveTextContent(/Mera has used today's reading\. 2 articles below are still unread\./);
  expect(screen.getAllByTestId('card-not-read')[0]).toHaveTextContent(/today's reading is used up/);
});

it('no unread story, no hold line even while reading is held', async () => {
  mockHeld = { held: true, resetAt: Date.now() + 3_600_000 };
  await setRows([row('s1', 60)]);
  await open();
  expect(screen.queryByTestId('fact-feed-hold-line')).toBeNull();
});

it('a story that drops below the bar keeps its place and chip for a second, then flies off and is counted as discarded', async () => {
  await setRows([row('a', 5), row('b', 10), row('c', 15)]);
  await open();
  expect(screen.queryByTestId('fact-feed-discarded-toggle')).toBeNull();
  await setRows([row('a', 5), below('b', 10), row('c', 15)]);
  // Still in its slot, between its neighbours, showing the Irrelevant chip; not yet in Discarded.
  expect(screen.getAllByTestId(/^card-[abc]$/, HIDDEN).map((n) => n.props.testID)).toEqual(['card-a', 'card-b', 'card-c']);
  expect(screen.getByText('Irrelevant', HIDDEN)).toBeTruthy();
  expect(screen.queryByTestId('fact-feed-discarded-toggle')).toBeNull();
  await advance(900);
  expect(screen.getByTestId('card-b', HIDDEN)).toBeTruthy();
  // The slot closes after the fly (500 ms), then it is only in Discarded.
  await advance(100 + 500);
  expect(screen.queryByTestId('card-b', HIDDEN)).toBeNull();
  expect(screen.getAllByTestId(/^card-[ac]$/)).toHaveLength(2);
  expect(screen.getByTestId('fact-feed-discarded-toggle')).toHaveTextContent(/Discarded by Mera · 1/);
});

it('with motion off the story only fades and collapses, quicker', async () => {
  mockMotion = false;
  await setRows([row('a', 5), row('b', 10)]);
  await open();
  await setRows([row('a', 5), below('b', 10)]);
  await advance(1000);
  expect(screen.getByTestId('card-b', HIDDEN)).toBeTruthy();
  await advance(200);
  expect(screen.queryByTestId('card-b', HIDDEN)).toBeNull();
  expect(screen.getByTestId('fact-feed-discarded-toggle')).toHaveTextContent(/Discarded by Mera · 1/);
});

it('the Discarded section is collapsed until tapped', async () => {
  await setRows([row('a', 5), below('d', 30)]);
  await open();
  const toggle = screen.getByTestId('fact-feed-discarded-toggle');
  expect(toggle).toHaveTextContent(/Discarded by Mera · 1/);
  expect(toggle.props.accessibilityState).toMatchObject({ expanded: false });
  expect(screen.queryByTestId('card-d')).toBeNull();
  await fireEvent.press(toggle);
  expect(screen.getByTestId('card-d')).toBeTruthy();
  expect(screen.getByTestId('fact-feed-discarded-toggle').props.accessibilityState).toMatchObject({ expanded: true });
  await fireEvent.press(screen.getByTestId('fact-feed-discarded-toggle'));
  expect(screen.queryByTestId('card-d')).toBeNull();
});

it('the preview counts shown stories only, never discarded or leaving ones', async () => {
  const count = jest.fn();
  await setRows([row('a', 5), row('b', 10), below('d', 30)]);
  await render(<FactFeedScreen factId="f1" statement="s" onPreviewPress={() => {}} onPreviewCount={count} />);
  expect(count).toHaveBeenLastCalledWith(2);
  await setRows([row('a', 5), below('b', 10), below('d', 30)]);
  expect(count).toHaveBeenLastCalledWith(1);
});

const sail = { matchedTopics: [{ topicId: 't2', text: 'sailing' }], factIds: ['f2'] } as Partial<ForYouSuggestion>;
const openFull = () => render(<FactFeedScreen factId="f1" statement="I cycle to work" />);

it('a leaving story keeps its card mounted, hides it from VoiceOver and shows the copy that was on screen', async () => {
  // b (Paper b) fronts the story on screen over its unread copy b2; once both are discarded b2, now
  // with an image, fronts the discarded story.
  await setRows([row('a', 5), row('b', 10), unread('b2', 8), row('c', 15)]);
  await open();
  expect(screen.getByTestId('card-b', HIDDEN)).toBeTruthy();
  expect(mockMounts.b).toBe(1);
  await setRows([row('a', 5), below('b', 10), below('b2', 8, { image_url: 'https://img.example/b2.jpg' }), row('c', 15)]);
  expect(screen.queryByTestId('card-b2', HIDDEN)).toBeNull();
  expect(screen.getByTestId('card-b', HIDDEN)).toBeTruthy();
  expect(mockMounts.b).toBe(1);
  expect(screen.getByText('Irrelevant', HIDDEN)).toBeTruthy();
  const wrapper = screen.getByTestId('fact-feed-leaving', HIDDEN);
  expect(wrapper.props.accessibilityElementsHidden).toBe(true);
  expect(wrapper.props.importantForAccessibility).toBe('no-hide-descendants');
});

it('a story whose rows move to another fact still leaves in place, then is gone', async () => {
  await setRows([row('a', 5), row('b', 10), row('c', 15)]);
  await open();
  await setRows([row('a', 5), below('b', 10, sail), row('c', 15)]);
  expect(screen.getAllByTestId(/^card-[abc]$/, HIDDEN).map((n) => n.props.testID)).toEqual(['card-a', 'card-b', 'card-c']);
  await advance(1700);
  expect(screen.queryByTestId('card-b', HIDDEN)).toBeNull();
});

it('a leaving row that never mounts its animation still goes, and then counts as discarded', async () => {
  mockLeavingInert = true;
  await setRows([row('a', 5), row('b', 10)]);
  await open();
  await setRows([row('a', 5), below('b', 10)]);
  expect(screen.getByTestId('card-b', HIDDEN)).toBeTruthy();
  expect(screen.queryByTestId('fact-feed-discarded-toggle')).toBeNull();
  await advance(1700);
  expect(screen.queryByTestId('card-b', HIDDEN)).toBeNull();
  expect(screen.getByTestId('fact-feed-discarded-toggle')).toHaveTextContent(/Discarded by Mera · 1/);
});

it('Next skips a fact that holds only unread stories, as Interests does', async () => {
  await setRows([row('a', 5), unread('v', 5, sail)]);
  await openFull();
  expect(screen.queryByTestId('fact-feed-next')).toBeNull();
  expect(screen.getByTestId('fact-feed-back-to-interests')).toBeTruthy();
});

it('a fact opened directly with every story discarded says so above the Discarded section', async () => {
  await setRows([below('a', 5), below('c', 15)]);
  await openFull();
  expect(screen.getByTestId(/^fact-feed-empty/)).toBeTruthy();
  expect(screen.getByTestId('fact-feed-discarded-toggle')).toHaveTextContent(/Discarded by Mera · 2/);
});

it('the hold line counts unread articles, every copy of a story included', async () => {
  mockHeld = { held: true, resetAt: Date.now() + 3_600_000 };
  await setRows([unread('b', 5), unread('b2', 6), unread('u1', 7), row('s1', 60)]);
  await open();
  expect(screen.getByTestId('fact-feed-hold-line')).toHaveTextContent(/3 articles below are still unread\./);
});

it('a discarded story never carries the NEW badge', async () => {
  const { useSectionVisitsStore } = jest.requireActual('@/lib/stores/section-visits-store');
  useSectionVisitsStore.setState({ visits: { f1: NOW - 3 * 3_600_000 }, hydrated: true, hydrate: async () => {}, markVisited: () => {} });
  await setRows([row('a', 5), below('d', 30)]);
  await openFull();
  await advance(0);
  await fireEvent.press(screen.getByTestId('fact-feed-discarded-toggle'));
  expect(mockProps.a.isNew).toBe(true);
  expect(mockProps.d.isNew).toBe(false);
});
