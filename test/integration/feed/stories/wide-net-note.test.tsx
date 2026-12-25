// The followed-story page's wide-net note: an i beside the title; tapping the title or the i opens
// the reason and how to remove an article, tapping again closes it. The real screen over the
// in-memory DB, with the same mocks as story-timeline-screen.test.tsx. Real en copy, so the remove
// line names the same menu action the article's ••• sheet shows.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import React from 'react';
import StoryTimelineScreen from '@/components/custom/tracked-stories/StoryTimelineScreen';
import { trackStory } from '@/lib/database/services/tracked-story-service';
import i18n from '@/lib/i18n';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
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
  const R = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  // iOS says a Modal is gone through onDismiss; the delete question waits for it.
  const MockModal = ({ visible, children, onDismiss }: { visible?: boolean; children?: React.ReactNode; onDismiss?: () => void }) => {
    const was = R.useRef(visible);
    R.useEffect(() => {
      if (was.current && !visible) onDismiss?.();
      was.current = visible;
    }, [visible, onDismiss]);
    return visible ? <View>{children}</View> : null;
  };
  return { __esModule: true, default: MockModal };
});
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
  initialWindowMetrics: { insets: { top: 47, bottom: 34, left: 0, right: 0 }, frame: { x: 0, y: 0, width: 390, height: 844 } },
}));

let mockBlocked: { permanent: boolean } | null = null;
jest.mock('@/lib/translation-service', () => ({
  ...jest.requireActual('@/lib/translation-service'),
  useTranslationBlocked: () => mockBlocked,
}));
afterEach(() => {
  mockBlocked = null;
  useAppLanguageStore.setState({ appLanguage: 'en' });
});

beforeAll(initI18nEn, 60_000);

beforeAll(initI18nEn, 60_000);

const open = (id: string) => render(<StoryTimelineScreen trackedStoryId={id} onBack={() => {}} onDeleted={() => {}} />);
const body = () => screen.queryByText(i18n.t('trackedStories.wideNetBody'));

it('the header opens the note and closes it again, with nothing shown until then', async () => {
  const story = await trackStory({
    stableClusterId: null,
    articleId: 'a1',
    title: 'Harbour bridge',
    originSurface: 'feed',
    topicText: 'harbour bridge repairs',
    initialSnapshot: { articleId: 'a1', title: 'Headline a1', pubDateMs: Date.now() - 3_600_000, languageCode: 'en' },
  });
  await open(story.id);
  const info = await screen.findByTestId('story-wide-net-info');
  expect(info.props.accessibilityState).toMatchObject({ expanded: false });
  expect(info.props.accessibilityHint).toBe(i18n.t('trackedStories.wideNetTitle'));
  // The button speaks the title on screen, as a heading.
  expect(info.props.accessibilityRole).toBe('header');
  expect(info.props.accessibilityLabel).toBe('harbour bridge repairs');
  expect(body()).toBeNull();

  await fireEvent.press(info);
  expect(body()).toBeTruthy();
  const remove = i18n.t('trackedStories.wideNetRemove', { action: i18n.t('trackedStories.removeMemberAction') });
  expect(remove).toContain('Not part of this story');
  expect(screen.getByText(remove)).toBeTruthy();
  expect(screen.getByTestId('story-wide-net-info').props.accessibilityState).toMatchObject({ expanded: true });

  await fireEvent.press(screen.getByTestId('story-wide-net-info'));
  await waitFor(() => expect(body()).toBeNull());
});

it('the i sits inside the title text, after the last word, and nothing clamps it away', async () => {
  const story = await trackStory({
    stableClusterId: null,
    articleId: 'a1',
    title: 'Harbour bridge',
    originSurface: 'feed',
    topicText: 'harbour bridge repairs',
    initialSnapshot: { articleId: 'a1', title: 'Headline a1', pubDateMs: Date.now() - 3_600_000, languageCode: 'en' },
  });
  await open(story.id);
  const info = await screen.findByTestId('story-wide-net-info');
  // The title is one Text that holds the i, so the i wraps with the words.
  const title = within(info).getByText(/harbour bridge repairs/);
  expect(within(title).getByTestId('story-wide-net-icon', { includeHiddenElements: true })).toBeTruthy();
  expect(title.props.numberOfLines).toBeUndefined();
});

it('a failed translation is spoken in the title’s label, with no button inside the button', async () => {
  mockBlocked = { permanent: false };
  useAppLanguageStore.setState({ appLanguage: 'pt' });
  const story = await trackStory({
    stableClusterId: null,
    articleId: 'a1',
    title: 'Harbour bridge',
    originSurface: 'feed',
    topicText: 'harbour bridge repairs',
    initialSnapshot: { articleId: 'a1', title: 'Headline a1', pubDateMs: Date.now() - 3_600_000, languageCode: 'en' },
  });
  await open(story.id);
  const info = await screen.findByTestId('story-wide-net-info');
  await waitFor(() =>
    expect(screen.getByTestId('story-wide-net-info').props.accessibilityLabel).toBe(`harbour bridge repairs, ${i18n.t('feed.translationFailed')}`),
  );
  expect(within(info).queryByRole('button', { name: i18n.t('feed.translationFailed') })).toBeNull();
});

it('a story with no articles has no i', async () => {
  const story = await trackStory({ stableClusterId: null, articleId: '', title: 'Harbour bridge', originSurface: 'chat', topicText: 'harbour bridge repairs' });
  await open(story.id);
  expect(await screen.findByTestId('story-timeline-keep-for')).toBeTruthy();
  expect(screen.queryByTestId('story-wide-net-info')).toBeNull();
});
