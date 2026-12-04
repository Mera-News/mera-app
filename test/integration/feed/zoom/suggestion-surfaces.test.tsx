// The fact page's compact rows and the fact feed's cards zoom into the article (Link, iOS 18+): a tap
// pushes the suggestion once and runs the sectioned open bookkeeping once. Faked: expo-router's Link (asChild contract), the data edges.
import { act, fireEvent, render } from '@testing-library/react-native';
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import FactPage from '@/components/custom/facts/FactPage';
import FactFeedScreen from '@/components/custom/for-you/FactFeedScreen';
import { initI18nEn } from '@/test/helpers';

const mockPush = jest.fn();
const mockMark = jest.fn();
const mockImperative = jest.fn();
jest.mock('expo-router', () => {
  const R = jest.requireActual('react');
  const Link = ({ href, onPress, children }: { href: unknown; onPress?: (e: unknown) => void; children: React.ReactElement }) =>
    R.cloneElement(R.Children.only(children), {
      onPress: (e: unknown) => {
        onPress?.(e);
        mockPush(href);
      },
    });
  Link.AppleZoom = ({ children, ...rest }: { children: React.ReactElement }) => R.cloneElement(children, rest);
  const nav = jest.requireActual('expo-router/react-navigation');
  return {
    __esModule: true,
    Link,
    router: { push: mockPush, canGoBack: () => false, back: () => {} },
    useRouter: () => ({ push: mockPush }),
    usePathname: () => '/',
    useLocalSearchParams: () => ({}),
    useSegments: () => [],
    useFocusEffect: () => {},
    useIsFocused: nav.useIsFocused,
    useNavigation: nav.useNavigation,
    useRoute: nav.useRoute,
  };
});

const story = {
  data: {
    _id: 'sug-1',
    articleId: 'a-1',
    title_en: 'Cabinet falls after the budget vote',
    publication_name: 'Harbour Daily',
    language_code: 'en',
    relevance: 0.6,
  },
  members: [],
  pubDateMs: 1,
  addedMs: 1,
};
jest.mock('@/lib/stores/fact-rows-selector', () => ({
  ...jest.requireActual('@/lib/stores/fact-rows-selector'),
  buildFactRows: () => ({ rows: [{ factId: 'f1', statement: 's', groups: [story] }] }),
  leftOutStories: () => [],
}));
jest.mock('@/lib/database/services/topic-planning-service', () => ({
  generateMoreAndWait: jest.fn(),
  holdFactOnScreen: () => () => {},
  promisesRemoval: () => false,
}));
jest.mock('@/lib/database/services/fact-service', () => ({
  ...jest.requireActual('@/lib/database/services/fact-service'),
  observeFact: () => require('rxjs').of({ id: 'f1', statement: 's', metadata: {}, weight: null, topicsStatus: 'done' }),
}));
jest.mock('@/lib/database/services/topic-service', () => ({
  ...jest.requireActual('@/lib/database/services/topic-service'),
  observeByFact: () => require('rxjs').of([]),
}));
jest.mock('@/lib/database/services/topic-decline-service', () => ({
  ...jest.requireActual('@/lib/database/services/topic-decline-service'),
  listDeclinedTopics: () => require('rxjs').of([]),
}));
jest.mock('@/components/custom/for-you/use-section-snapshots', () => ({ useSectionSnapshots: () => ({}) }));
jest.mock('@/components/custom/feed/use-session-geo-context', () => ({
  useSessionGeoLanguageContext: () => ({}),
  withLiveMutes: (held: unknown) => held,
}));
jest.mock('@/lib/user-context/user-geo-language-context', () => ({ useUserGeoLanguageContext: () => ({}) }));
jest.mock('@/lib/hooks/use-open-suggestion', () => ({
  useOpenSuggestion: () => mockImperative,
  useMarkSuggestionOpened: () => mockMark,
}));
jest.mock('@/lib/stores/selectors', () => ({ useForYouSuggestions: () => [story.data] }));
jest.mock('react-native/Libraries/Modal/Modal', () => {
  const { View } = require('react-native');
  return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('@/components/custom/MeraLogo', () => () => null);
jest.mock('@/components/ui/bottom-sheet', () => ({ BottomSheet: () => null }));
jest.mock('@/components/ui/confirm-dialog', () => ({ ConfirmDialog: () => null }));
jest.mock('@/components/custom/facts/AddTopicModal', () => () => null);
jest.mock('@/components/custom/facts/FactPlacesRow', () => ({ FactPlacesRow: () => null }));

beforeAll(initI18nEn);
beforeEach(() => jest.clearAllMocks());

it('a fact page story row pushes its suggestion once, with the bookkeeping once and no imperative open', async () => {
  const view = await render(
    <GestureHandlerRootView>
      <FactPage factId="f1" from="feed" statement="s" />
    </GestureHandlerRootView>,
  );
  await act(async () => {});
  const row = view.getByTestId('card-sug-1');
  const at = (x: number, y: number) => ({ nativeEvent: { pageX: x, pageY: y } });
  await fireEvent(row, 'pressIn', at(10, 10));
  await fireEvent(row, 'pressOut', at(10, 10));
  await fireEvent.press(row);
  expect(mockMark).toHaveBeenCalledTimes(1);
  expect(mockMark).toHaveBeenCalledWith(expect.objectContaining({ _id: 'sug-1' }));
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/logged-in/suggestion-detail', params: { articleSuggestionId: 'sug-1' } });
  expect(mockImperative).not.toHaveBeenCalled();
});

it('a fact feed card pushes its suggestion once, with the bookkeeping once and no imperative open', async () => {
  const view = await render(
    <GestureHandlerRootView>
      <FactFeedScreen factId="f1" statement="s" />
    </GestureHandlerRootView>,
  );
  await act(async () => {});
  const card = view.getByTestId('card-sug-1');
  const at = (x: number, y: number) => ({ nativeEvent: { pageX: x, pageY: y } });
  await fireEvent(card, 'pressIn', at(10, 10));
  await fireEvent(card, 'pressOut', at(10, 10));
  await fireEvent.press(card);
  expect(mockMark).toHaveBeenCalledTimes(1);
  expect(mockMark).toHaveBeenCalledWith(expect.objectContaining({ _id: 'sug-1' }));
  expect(mockPush).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/logged-in/suggestion-detail', params: { articleSuggestionId: 'sug-1' } });
  expect(mockImperative).not.toHaveBeenCalled();
});
