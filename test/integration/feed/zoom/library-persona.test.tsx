// Saved, History (reading log) and the persona article list open their article through expo-router's Link
// (Apple's zoom on iOS 18+): a tap pushes once, to the expected href. Mocked: expo-router's Link (its asChild
// contract: the child gets role "link" and onPress = ours, then the push; Link.AppleZoom is expo-router's own
// Slot, which throws on an array style), the visits read and the section snapshots (database edges).
// Saved runs over the in-memory DB.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import PersonaArticleList from '@/components/custom/config-panel/PersonaArticleList';
import ReadingLogScreen from '@/components/custom/library/ReadingLogScreen';
import SavedSuggestionsScreen from '@/components/custom/saved-suggestions/SavedSuggestionsScreen';
import { saveStandaloneArticle, saveSuggestion } from '@/lib/database/services/saved-article-suggestion-service';
import { __resetSavedStateForTests } from '@/lib/saved-state';
import { setHeadlineTitles } from '@/lib/headline-titles/headline-title-store';
import { useForYouStore, type ForYouSuggestion } from '@/lib/stores/for-you-store';
import { initI18nEn } from '@/test/helpers';
import { newsArticle, seedSuggestion } from '../detail/seed';

const mockPush = jest.fn();
// An imperative push can carry no zoom source: the rows must not use it.
const mockRouterPush = jest.fn();
jest.mock('expo-router', () => {
  const R = jest.requireActual('react');
  const Link = ({ href, onPress, children }: { href: unknown; onPress?: (e: unknown) => void; children: React.ReactElement }) =>
    R.cloneElement(R.Children.only(children), {
      role: 'link',
      onPress: (e: unknown) => {
        onPress?.(e);
        mockPush(href);
      },
    });
  Link.AppleZoom = jest.requireActual('expo-router/build/ui/Slot').Slot;
  const nav = jest.requireActual('expo-router/react-navigation');
  return {
    __esModule: true,
    Link,
    router: { push: mockRouterPush },
    useRouter: () => ({ push: mockRouterPush }),
    usePathname: () => '/',
    useLocalSearchParams: () => ({}),
    useSegments: () => [],
    useFocusEffect: (cb: () => void) => R.useEffect(cb, [cb]),
    useIsFocused: nav.useIsFocused,
    useNavigation: nav.useNavigation,
    useRoute: nav.useRoute,
  };
});
jest.mock('react-native/Libraries/Modal/Modal', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated/mock');
  return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => true };
});
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
  initialWindowMetrics: { insets: { top: 47, bottom: 34, left: 0, right: 0 }, frame: { x: 0, y: 0, width: 390, height: 844 } },
}));
// The old imperative opener: must never run now (it would push a second time).
const mockOpenArticle = jest.fn();
jest.mock('@/lib/hooks/use-open-article', () => ({ useOpenArticle: () => mockOpenArticle }));
jest.mock('@/components/custom/library/use-activity-visits', () => ({
  useActivityVisits: () => ({
    loading: false,
    stats: {},
    visits: [
      { articleId: 'a1', articleUrl: 'u1', publicationName: 'Harbour Daily', countryCode: 'NL', titleEn: 'Cabinet falls', titleOriginal: null, visitedAt: Date.now(), languageCode: 'en' },
      { articleId: null, articleUrl: 'u2', publicationName: 'Dock Post', countryCode: 'NL', titleEn: 'No id row', titleOriginal: null, visitedAt: Date.now() - 1000, languageCode: 'en' },
    ],
  }),
}));
const mockSnapshots = {
  topics: new Map([['t1', { factId: 'f1', weight: 0.8, highPriority: false, status: 'active' }]]),
  facts: new Map([['f1', { weight: 1, createdAtMs: 1, statement: 'I sail' }]]),
  locations: new Map(),
  factStatements: new Map([['f1', 'I sail']]),
  hasTopics: true,
};
jest.mock('@/components/custom/for-you/use-section-snapshots', () => ({ useSectionSnapshots: () => mockSnapshots }));

/** The Persona list of the fact's topic, over one relevant story of the feed store. */
async function openPersonaList() {
  const at = new Date().toISOString();
  const story = {
    _id: 'sug-9', articleId: 'a0000000000000000000000a', status: 'complete', relevance: 0.7, reason: 'You sail.', title_en: 'Persona story', title_original: null,
    publication_name: 'Harbour Daily', country_code: 'NL', language_code: 'nl', image_url: null, article_url: null, clusters: [], userTopicIds: [],
    matchedTopics: [{ topicId: 't1', text: 'topic' }], factIds: ['f1'], firstPubDate: at, createdAt: at,
  } as unknown as ForYouSuggestion;
  useForYouStore.setState({ suggestions: [story] });
  await render(<PersonaArticleList topicTexts={['topic']} factId="f1" topicId="t1" onBack={() => {}} />);
}

beforeAll(initI18nEn, 60_000);
beforeEach(() => {
  mockPush.mockClear();
  mockRouterPush.mockClear();
  mockOpenArticle.mockClear();
  __resetSavedStateForTests();
  useForYouStore.setState({ suggestions: [] });
});

it('Saved: an article row pushes article-detail once, with no reason lookup', async () => {
  await saveStandaloneArticle(newsArticle('art-1', { title_en_internal_only: 'Headline art-1', title: 'Headline art-1' }));
  await render(<SavedSuggestionsScreen list="later" />);
  const row = await screen.findByTestId('saved-item-art-1');
  await fireEvent(row, 'pressIn', { nativeEvent: { pageX: 10, pageY: 10 } });
  await fireEvent.press(row, { nativeEvent: { pageX: 11, pageY: 11 } });
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/logged-in/article-detail', params: { articleId: 'art-1' } });
  expect(mockRouterPush).not.toHaveBeenCalled();
});

it('Saved: a suggestion row pushes suggestion-detail once, by the suggestion id', async () => {
  await saveSuggestion(await seedSuggestion({ _id: 'sug-1' }));
  await render(<SavedSuggestionsScreen list="later" />);
  const row = await screen.findByTestId('card-sug-1');
  await fireEvent(row, 'pressIn', { nativeEvent: { pageX: 10, pageY: 10 } });
  await fireEvent.press(row, { nativeEvent: { pageX: 11, pageY: 11 } });
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/logged-in/suggestion-detail', params: { articleSuggestionId: 'sug-1' } });
  expect(mockRouterPush).not.toHaveBeenCalled();
});

describe('History', () => {
  it('a row with an id pushes the article route (preferReason) once; the opener never runs', async () => {
    await render(<ReadingLogScreen initialDay={null} language={null} onBack={() => {}} />);
    const row = screen.getByTestId('reading-log-row-a1');
    // Still a button to VoiceOver, not the Link's "link".
    expect(row.props.role).toBe('button');
    await fireEvent(row, 'pressIn', { nativeEvent: { pageX: 10, pageY: 10 } });
    await fireEvent.press(row, { nativeEvent: { pageX: 11, pageY: 11 } });
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/logged-in/article-detail', params: { articleId: 'a1', preferReason: '1' } });
    expect(mockOpenArticle).not.toHaveBeenCalled();
  });

  it('a row with no id stays disabled and opens nothing', async () => {
    await render(<ReadingLogScreen initialDay={null} language={null} onBack={() => {}} />);
    const row = screen.getByTestId('reading-log-row-1');
    await fireEvent(row, 'pressIn', { nativeEvent: { pageX: 10, pageY: 10 } });
    await fireEvent.press(row, { nativeEvent: { pageX: 11, pageY: 11 } });
    expect(mockPush).not.toHaveBeenCalled();
  });
});

it('Persona list: a row pushes the article route (preferReason) once, by the article id', async () => {
  await openPersonaList();
  const title = await screen.findByText('Persona story');
  await act(async () => {});
  await fireEvent(title, 'pressIn', { nativeEvent: { pageX: 10, pageY: 10 } });
  await fireEvent.press(title, { nativeEvent: { pageX: 11, pageY: 11 } });
  await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/logged-in/article-detail', params: { articleId: 'a0000000000000000000000a', preferReason: '1' } });
  expect(mockOpenArticle).not.toHaveBeenCalled();
});

it('Persona list: a row shows the server title, looked up by the article id', async () => {
  setHeadlineTitles('en', { a0000000000000000000000a: 'Server title' });
  await openPersonaList();
  expect(await screen.findByText('Server title')).toBeTruthy();
});
