// The followed-story page rendered: the "Keep articles for" choice under the header (also on a story with
// no articles yet; the chip opens into its menu, and a shorter window, once confirmed, shortens the story), and the check-gap row in the list. The real screen,
// hook, KeepArticlesChoice and services over the in-memory DB. Mocked: expo-router (focus runs as an effect),
// the RN Modal spec and the safe-area insets, as in the zoom suite.
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import KeepArticlesChoice from '@/components/custom/sheets/KeepArticlesChoice';
import StoryTimelineScreen from '@/components/custom/tracked-stories/StoryTimelineScreen';
import { useStoryTimelineScreen } from '@/components/custom/tracked-stories/useStoryTimelineScreen';
import * as locations from '@/lib/database/services/location-service';
import {
  applyUpdates,
  getTrackedStoryById,
  stampChecked,
  trackStory,
  type TrackedStoryMemberSnapshot,
} from '@/lib/database/services/tracked-story-service';
import { useOriginalPublicationStore, usePublicationDisplayStore } from '@/lib/stores/publication-display-store';
import { STORY_KEEP_FOR_VALUES } from '@/lib/tracking/story-keep';
import { initI18nEn } from '@/test/helpers';
import { openChoiceMenu } from '@/test/integration/feed/nav/choice-menu-support';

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

beforeAll(initI18nEn, 60_000);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const snap = (articleId: string, ageMs: number): TrackedStoryMemberSnapshot => ({
  articleId,
  title: `Headline ${articleId}`,
  pubDateMs: Date.now() - ageMs,
  languageCode: 'en',
});

it('a story with no articles yet still shows the choice, on its stored setting', async () => {
  const story = await trackStory({ stableClusterId: null, articleId: '', title: 'Harbour bridge', originSurface: 'chat', topicText: 'harbour bridge repairs' });
  await render(<StoryTimelineScreen trackedStoryId={story.id} onBack={() => {}} onDeleted={() => {}} />);
  expect(await screen.findByTestId('story-timeline-keep-for')).toBeTruthy();
  expect(screen.getByText('Keep articles on your device for', { includeHiddenElements: true })).toBeTruthy();
  expect(screen.queryByTestId(/^story-timeline-card-/)).toBeNull();
  await openChoiceMenu('story-timeline-keep-for', STORY_KEEP_FOR_VALUES);
  const twoDays = screen.getByTestId('story-timeline-keep-for-2d');
  expect(twoDays.props.accessibilityState).toMatchObject({ checked: true });
});

it('a confirmed shorter window drops the older article from the page', async () => {
  const story = await trackStory({
    stableClusterId: null,
    articleId: 'recent',
    title: 'Headline recent',
    originSurface: 'feed',
    topicText: 'harbour bridge repairs',
    keepFor: 'always',
    initialSnapshot: snap('recent', HOUR),
  });
  await applyUpdates(story.id, { newMemberIds: ['old'], newSnapshots: [snap('old', 10 * DAY)] });
  await render(<StoryTimelineScreen trackedStoryId={story.id} onBack={() => {}} onDeleted={() => {}} />);
  expect(await screen.findByTestId('story-timeline-card-old')).toBeTruthy();

  await openChoiceMenu('story-timeline-keep-for', STORY_KEEP_FOR_VALUES);
  await fireEvent.press(await screen.findByTestId('story-timeline-keep-for-1w'));
  expect(screen.getByTestId('story-timeline-card-old')).toBeTruthy();
  await fireEvent.press(await screen.findByTestId('story-timeline-keep-for-confirm-confirm'));
  await waitFor(() => expect(screen.queryByTestId('story-timeline-card-old')).toBeNull());
  expect(screen.getByTestId('story-timeline-card-recent')).toBeTruthy();
  expect((await getTrackedStoryById(story.id))?.keepFor).toBe('1w');
});

it('View original in the header names a member\'s publication as it names itself', async () => {
  usePublicationDisplayStore.setState({ names: { 'Le Quotidien': 'Le Quotidien, Shown' } });
  useOriginalPublicationStore.setState({ names: { 'Le Quotidien': 'Le Quotidien, Own' } });
  const story = await trackStory({
    stableClusterId: null, articleId: 'recent', title: 'Headline recent', originSurface: 'feed',
    topicText: 'harbour bridge repairs', initialSnapshot: { ...snap('recent', HOUR), publicationName: 'Le Quotidien' },
  });
  await render(<StoryTimelineScreen trackedStoryId={story.id} onBack={() => {}} onDeleted={() => {}} />);
  await fireEvent.press(await screen.findByTestId('original-toggle'));
  expect(screen.getAllByText(/Le Quotidien, Own/, { includeHiddenElements: true }).length).toBeGreaterThan(0);
  expect(screen.queryByText(/Le Quotidien, Shown/, { includeHiddenElements: true })).toBeNull();
});

it('renders a gap row with both dates beside the cards', async () => {
  const story = await trackStory({
    stableClusterId: null,
    articleId: 'recent',
    title: 'Headline recent',
    originSurface: 'feed',
    topicText: 'harbour bridge repairs',
    keepFor: 'always',
    initialSnapshot: snap('recent', HOUR),
  });
  await applyUpdates(story.id, { newMemberIds: ['old'], newSnapshots: [snap('old', 9 * DAY)] });
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now');
  clock.mockReturnValue(now - 8 * DAY);
  await stampChecked(story.id);
  clock.mockReturnValue(now);
  await stampChecked(story.id);
  clock.mockRestore();

  await render(<StoryTimelineScreen trackedStoryId={story.id} onBack={() => {}} onDeleted={() => {}} />);
  const fmt = (ms: number) => new Date(ms).toLocaleDateString('en', { day: 'numeric', month: 'short' });
  const text = `Mera couldn't check between ${fmt(now - 8 * DAY)} and ${fmt(now - 2 * DAY)}`;
  expect(await screen.findByText(text)).toBeTruthy();
  expect(screen.getByTestId('story-timeline-card-recent')).toBeTruthy();
  expect(screen.getByTestId('story-timeline-card-old')).toBeTruthy();
});

it('the choice follows a new value from its host after a tap (a change made on the paired server)', async () => {
  const story = await trackStory({ stableClusterId: null, articleId: '', title: 'Harbour bridge', originSurface: 'chat', topicText: 'harbour bridge repairs', keepFor: 'always' });
  const checked = (v: string) => screen.getByTestId(`k-${v}`).props.accessibilityState?.checked;
  const view = await render(<KeepArticlesChoice storyId={story.id} value="always" testID="k" />);
  await screen.findByTestId('k-toggle');
  await openChoiceMenu('k', STORY_KEEP_FOR_VALUES);
  await fireEvent.press(await screen.findByTestId('k-1w'));
  await fireEvent.press(await screen.findByTestId('k-confirm-confirm'));
  await waitFor(() => expect(screen.getByTestId('k-toggle').props.accessibilityLabel).toBe('Keep articles on your device for, 1 week'));
  await view.rerender(<KeepArticlesChoice storyId={story.id} value="1w" testID="k" />);

  // the host reloaded after the setting went back to Always elsewhere
  await view.rerender(<KeepArticlesChoice storyId={story.id} value="always" testID="k" />);
  await openChoiceMenu('k', STORY_KEEP_FOR_VALUES);

  await waitFor(() => expect(checked('always')).toBe(true));
  expect(checked('1w')).toBe(false);
});

it('opens on the copies it keeps: no article is swapped once the page is drawn', async () => {
  // Two copies of one story: the first out in French, the later in the reader's own language, which leads.
  const copy = (id: string, ageMs: number, languageCode: string): TrackedStoryMemberSnapshot => ({
    ...snap(id, ageMs), title: 'Bridge reopens', titleOriginal: 'Bridge reopens', storyKey: 'k', countryCode: 'BEL', languageCode,
  });
  const story = await trackStory({
    stableClusterId: null, articleId: 'fr', title: 'Bridge reopens', originSurface: 'feed',
    topicText: 'harbour bridge repairs', keepFor: 'always', initialSnapshot: copy('fr', 2 * HOUR, 'fr'),
  });
  await applyUpdates(story.id, { newMemberIds: ['en'], newSnapshots: [copy('en', HOUR, 'en')] });

  // The reader's places take longer to read than the story, as on a phone.
  const places = await locations.getAll();
  const slow = jest.spyOn(locations, 'getAll').mockImplementation(() => new Promise((r) => setTimeout(() => r(places), 50)));
  const drawn: string[] = [];
  const { result } = await renderHook(() => {
    const page = useStoryTimelineScreen({ trackedStoryId: story.id, onBack: () => {}, onDeleted: () => {} });
    const ids = page.entries.map((e) => e.head.articleId).join();
    if (ids && ids !== drawn.at(-1)) drawn.push(ids);
    const { onFocus } = page;
    React.useEffect(() => onFocus(), [onFocus]); // the page is focused as it mounts
    return page;
  });
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  await act(() => new Promise((r) => setTimeout(r, 100)));
  slow.mockRestore();
  expect(drawn).toEqual(['en']);
});

describe('the filter', () => {
  const from = (id: string, ageMs: number, countryCode: string, publicationName: string, more: Partial<TrackedStoryMemberSnapshot> = {}) => ({
    ...snap(id, ageMs), countryCode, publicationName, ...more,
  });
  /** Four cards: `il` and `eg` are copies of one story, `eg` in front. */
  async function openStory(languages: Record<string, string> = {}) {
    const story = await trackStory({
      stableClusterId: null, articleId: 'one', title: 'Headline one', originSurface: 'feed',
      topicText: 'harbour bridge repairs', keepFor: 'always', initialSnapshot: from('one', HOUR, 'ISR', 'Srugim'),
    });
    const others = [
      from('eg', 2 * HOUR, 'EGY', 'Ahram', { storyKey: 'k', imageUrl: 'https://img.example/a.jpg' }),
      from('il', 3 * HOUR, 'ISR', 'Maariv', { storyKey: 'k' }),
      from('gb', 4 * HOUR, 'GBR', 'The Bridge'),
      from('old', 9 * DAY, 'GBR', 'Old Post'),
    ].map((o) => ({ ...o, languageCode: languages[o.articleId] }));
    await applyUpdates(story.id, { newMemberIds: others.map((o) => o.articleId), newSnapshots: others });
    await render(<StoryTimelineScreen trackedStoryId={story.id} onBack={() => {}} onDeleted={() => {}} />);
    await screen.findByTestId('story-timeline-card-eg');
    return story;
  }
  const press = (id: string) => act(async () => void (await fireEvent.press(screen.getByTestId(id))));
  const pick = (name: string) => act(async () => void (await fireEvent.press(screen.getByLabelText(new RegExp(`^${name}, `)))));
  const cards = () => screen.queryAllByTestId(/^story-timeline-card-[a-z]+$/).map((c) => c.props.testID.replace('story-timeline-card-', ''));
  const meta = () => screen.getByTestId('story-timeline-meta');
  const isOn = () => screen.getByTestId('story-filter-open', { includeHiddenElements: true }).props.accessibilityState.selected;

  it('shows one country, says so under the title, and Clear brings the whole story back', async () => {
    await openStory();
    expect(isOn()).toBe(false);
    expect(meta()).toHaveTextContent(/^Followed since .* · 4 articles/);

    await press('story-filter-open');
    expect(screen.getByLabelText('Israel, 2 articles')).toBeTruthy();
    expect(screen.getByText('Show 4 articles')).toBeTruthy();
    await pick('Israel');
    // The Israeli copy stands in for the Egyptian one that led the card.
    expect(cards()).toEqual(['one', 'il']);
    expect(screen.getByText('Show 2 articles')).toBeTruthy();
    expect(screen.queryByLabelText(/^The Bridge, /)).toBeNull();
    await pick('Maariv');
    expect(screen.getByText('Show 1 article')).toBeTruthy();
    await press('story-filter-show');
    expect(screen.queryByTestId('story-filter')).toBeNull();
    expect(cards()).toEqual(['il']);
    expect(meta()).toHaveTextContent('1 of 4 articles · Israel, Maariv');
    expect(isOn()).toBe(true);

    await press('story-filter-open');
    await press('story-filter-clear');
    expect(cards()).toEqual(['one', 'eg', 'gb', 'old']);
    expect(meta()).toHaveTextContent(/^Followed since /);
  });

  it('a second tap takes a choice off, and a search finds a publication', async () => {
    await openStory();
    await press('story-filter-open');
    await pick('United Kingdom');
    expect(cards()).toEqual(['gb', 'old']);
    await pick('United Kingdom');
    expect(cards()).toHaveLength(4);
    await act(async () => void (await fireEvent.changeText(screen.getByTestId('story-filter-search-field'), 'sru')));
    expect(screen.getByText('No countries found')).toBeTruthy();
    expect(screen.getByLabelText('Srugim, 1 article')).toBeTruthy();
    expect(screen.queryByLabelText(/^Maariv, /)).toBeNull();
  });

  it('shows one language, names it under the title, and finds it by its own name', async () => {
    await openStory({ il: 'he', eg: 'ar', gb: 'en', old: 'en' });
    await press('story-filter-open');
    expect(screen.getByLabelText('English, 3 articles')).toBeTruthy();
    await act(async () => void (await fireEvent.changeText(screen.getByTestId('story-filter-search-field'), 'עברית')));
    expect(screen.queryByLabelText(/^English, /)).toBeNull();
    await pick('Hebrew');
    await press('story-filter-show');
    expect(cards()).toEqual(['il']);
    expect(meta()).toHaveTextContent('1 of 4 articles · Hebrew');
  });

  it('an empty result offers every article, and brings the whole story back', async () => {
    await openStory();
    await press('story-filter-open');
    await pick('Old Post');
    await press('story-filter-show');
    expect(cards()).toEqual(['old']);
    await openChoiceMenu('story-timeline-keep-for', STORY_KEEP_FOR_VALUES);
    await fireEvent.press(await screen.findByTestId('story-timeline-keep-for-1w'));
    await fireEvent.press(await screen.findByTestId('story-timeline-keep-for-confirm-confirm'));
    expect(await screen.findByText('No articles found')).toBeTruthy();
    expect(meta()).toHaveTextContent('0 of 3 articles · Old Post');
    await press('story-filter-show-all');
    expect(cards()).toEqual(['one', 'eg', 'gb']);
  });

  it('removing a filtered card removes the copies it hides, and the export lists what is on screen', async () => {
    const story = await openStory();
    const { result } = await renderHook(() => useStoryTimelineScreen({ trackedStoryId: story.id, onBack: () => {}, onDeleted: () => {} }));
    await act(async () => void result.current.onFocus());
    await waitFor(() => expect(result.current.entries).toHaveLength(4));
    await act(async () => result.current.setFilter({ country: null, language: null, publication: 'Maariv' }));
    expect(result.current.exportRows.map((r) => r.id)).toEqual(['il']);
    await act(async () => result.current.setConfirmRemove(result.current.filtered.entries[0]));
    await act(async () => void (await result.current.handleConfirmRemove()));
    expect((await getTrackedStoryById(story.id))?.memberSnapshots?.map((s) => s.articleId).sort()).toEqual(['gb', 'old', 'one']);
  });
});
