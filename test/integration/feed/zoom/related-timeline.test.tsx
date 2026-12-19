// Related coverage and the followed-story timeline open rows through expo-router's Link (Apple zoom on iOS 18+):
// one push to the same route as before, bookkeeping once, and the "came from" row still goes back.
// Mocked: expo-router's Link, as its asChild contract (the child gets onPress = ours, then the push). The Link's
// push and the imperative router.push are separate mocks: an imperative push carries no zoom source, so a row
// that still opens through it fails here. The timeline runs the real screen over the in-memory DB.
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import RelatedCoverage from '@/components/custom/news-detail/RelatedCoverage';
import StoryTimelineScreen from '@/components/custom/tracked-stories/StoryTimelineScreen';
import { trackStory } from '@/lib/database/services/tracked-story-service';
import { createTopics } from '@/lib/database/services/topic-service';
import type { NewsArticle } from '@/lib/generated/graphql-types';
import { initI18nEn } from '@/test/helpers';

const mockLinkPush = jest.fn();
const mockRouterPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => {
  const R = jest.requireActual('react');
  const Link = ({ href, onPress, children }: { href: unknown; onPress?: (e: unknown) => void; children: React.ReactElement }) =>
    R.cloneElement(R.Children.only(children), {
      onPress: (e: unknown) => {
        onPress?.(e);
        mockLinkPush(href);
      },
    });
  Link.AppleZoom = ({ children, ...rest }: { children: React.ReactElement }) => R.cloneElement(children, rest);
  const nav = jest.requireActual('expo-router/react-navigation');
  return {
    __esModule: true,
    Link,
    // Wrapped: the factory runs at import time, before the mocks above are assigned.
    router: { push: (h: unknown) => mockRouterPush(h), back: () => mockBack() },
    useRouter: () => ({ push: (h: unknown) => mockRouterPush(h), back: () => mockBack() }),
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
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
  initialWindowMetrics: { insets: { top: 47, bottom: 34, left: 0, right: 0 }, frame: { x: 0, y: 0, width: 390, height: 844 } },
}));

beforeAll(initI18nEn, 60_000);
beforeEach(() => {
  mockLinkPush.mockClear();
  mockRouterPush.mockClear();
  mockBack.mockClear();
});

const art = (id: string, title: string) => ({ _id: id, title_english: title, title, publication_name: 'Harbour Daily' }) as unknown as NewsArticle;
const at = (x: number, y: number) => ({ nativeEvent: { pageX: x, pageY: y } });
async function tap(el: Parameters<typeof fireEvent.press>[0]) {
  await fireEvent(el, 'pressIn', at(100, 200));
  await fireEvent.press(el, at(101, 201));
}

describe('RelatedCoverage', () => {
  const rows = [
    { id: 'a-sug', article: art('a-sug', 'Local sibling story'), suggestionId: 'sug-9' },
    { id: 'a-plain', article: art('a-plain', 'Server only story') },
    { id: 'a-from', article: art('a-from', 'Where you came from') },
  ];
  const mount = () =>
    render(
      <RelatedCoverage rows={rows} selfArticleId="self-1" fromArticleId="a-from" loading={false} loadingMore={false} error={false} onRetry={() => {}} />,
    );

  it('a row with a suggestion opens suggestion-detail through the Link once, and reads Opened', async () => {
    await mount();
    await tap(screen.getByText('Local sibling story', { includeHiddenElements: true }));
    expect(mockLinkPush).toHaveBeenCalledTimes(1);
    expect(mockLinkPush).toHaveBeenCalledWith({ pathname: '/logged-in/suggestion-detail', params: { articleSuggestionId: 'sug-9', from: 'self-1' } });
    expect(mockRouterPush).not.toHaveBeenCalled();
    expect(await screen.findByText(/Opened/, { includeHiddenElements: true })).toBeTruthy();
  });

  it('a row without one opens article-detail through the Link, with no reason lookup', async () => {
    await mount();
    await tap(screen.getByText('Server only story', { includeHiddenElements: true }));
    expect(mockLinkPush).toHaveBeenCalledTimes(1);
    expect(mockLinkPush).toHaveBeenCalledWith({ pathname: '/logged-in/article-detail', params: { articleId: 'a-plain', from: 'self-1' } });
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it('the came-from row goes back and never pushes', async () => {
    await mount();
    await tap(screen.getByText('Where you came from', { includeHiddenElements: true }));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockLinkPush).not.toHaveBeenCalled();
    expect(mockRouterPush).not.toHaveBeenCalled();
  });
});

describe('StoryTimelineScreen', () => {
  it('a row opens the article route with the story ids through the Link once; no imperative push', async () => {
    const [topic] = await createTopics([
      { text: 'harbour bridge repairs', weight: 0.85, status: 'active', provenance: 'tracked', highPriority: true },
    ]);
    const story = await trackStory({
      stableClusterId: 'sc-1',
      articleId: 'm1',
      title: 'Headline m1',
      originSurface: 'feed',
      topicId: topic.id,
      topicText: 'harbour bridge repairs',
      llmHeadline: 'Harbour bridge repairs',
      initialSnapshot: { articleId: 'm1', title: 'Headline m1', pubDateMs: Date.now() - 3_600_000, languageCode: 'en', countryCode: 'NLD' },
    });
    await render(<StoryTimelineScreen trackedStoryId={story.id} onBack={() => {}} onDeleted={() => {}} />);
    await tap(await screen.findByTestId('story-timeline-card-m1'));
    expect(mockLinkPush).toHaveBeenCalledTimes(1);
    expect(mockLinkPush).toHaveBeenCalledWith({
      pathname: '/logged-in/article-detail',
      params: { articleId: 'm1', preferReason: '1', stableClusterId: 'sc-1', trackedStoryId: story.id },
    });
    // Let the old opener's lookup settle, had it run: it would push a second time.
    await new Promise((r) => setTimeout(r, 200));
    expect(mockRouterPush).not.toHaveBeenCalled();
  });
});
