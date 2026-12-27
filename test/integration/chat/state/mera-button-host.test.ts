// The Mera button host's wiring over the REAL stores: it shows by route, once the corner has
// hydrated, and never while the chat is open or still moving (useFloatingChatShown). A tap on an
// article page opens the chat on that article through the real floating-chat store.
import { act, renderHook } from '@testing-library/react-native';
import {
  hydrateMeraButtonCorner,
  resetMeraButtonCorner,
  useMeraCornerStore,
} from '@/components/custom/mera-button/corner';
import { buttonContextFor, meraButtonVisible, routeKindFor } from '@/components/custom/mera-button/host-rules';
import { openMeraChat } from '@/components/custom/mera-button/open-mera-chat';
import { useFloatingChatShown, useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { resetMeraAi, useMeraAi } from '@/lib/subscription/use-mera-ai';

/** What MeraButtonHost computes: the route from the segments, the two store reads, the rules. */
function useShown(segments: string[], extra: { arrangeOpen?: boolean; keyboardUp?: boolean } = {}): boolean {
  const hydrated = useMeraCornerStore((s) => s.hydrated);
  const chatOpen = useFloatingChatShown();
  const meraAi = useMeraAi();
  return meraButtonVisible({
    route: routeKindFor(segments),
    hydrated,
    chatOpen,
    arrangeOpen: extra.arrangeOpen ?? false,
    keyboardUp: extra.keyboardUp ?? false,
    scrolledAway: false,
    meraAi,
  });
}

const TAB = ['logged-in', 'app_container', 'feed'];

beforeEach(() => {
  resetMeraButtonCorner();
  useFloatingChatStore.getState().reset();
  useSubscriptionStore.getState().reset();
  resetMeraAi();
  useSubscriptionStore.setState({ serverTier: 'individual' });
});

describe('useFloatingChatShown', () => {
  it('is false on a closed chat, true while it is open, and true while it is still moving', async () => {
    const { result } = await renderHook(() => useFloatingChatShown());
    expect(result.current).toBe(false);

    await act(() => useFloatingChatStore.getState().expand());
    expect(result.current).toBe(true);

    // The store collapsed but ChatPopover's close animation has not finished: still shown.
    await act(() => useFloatingChatStore.getState().setChatShown(true));
    await act(() => useFloatingChatStore.getState().collapse());
    expect(useFloatingChatStore.getState().isExpanded).toBe(false);
    expect(result.current).toBe(true);

    await act(() => useFloatingChatStore.getState().setChatShown(false));
    expect(result.current).toBe(false);
  });
});

describe('Free (Mera AI off)', () => {
  it('shows no button, stays hidden while unsettled, and appears when the trial starts, with no relaunch', async () => {
    await hydrateMeraButtonCorner();
    useSubscriptionStore.getState().reset();
    resetMeraAi();
    const { result } = await renderHook(() => useShown(TAB));
    expect(result.current).toBe(false); // unknown: nothing answered yet, no flash in

    await act(async () => useSubscriptionStore.setState({ serverTier: 'none' }));
    expect(result.current).toBe(false); // Free

    await act(async () => useSubscriptionStore.setState({ serverTier: 'individual' }));
    expect(result.current).toBe(true); // trial started
  });
});

describe('when the button shows', () => {
  it('is hidden until the stored corner has loaded, then shows on a tab', async () => {
    const { result } = await renderHook(() => useShown(TAB));
    expect(result.current).toBe(false);

    await act(async () => {
      await hydrateMeraButtonCorner();
    });
    expect(result.current).toBe(true);
  });

  it('hides while the chat is open or moving, and comes back when it is gone', async () => {
    await hydrateMeraButtonCorner();
    const { result } = await renderHook(() => useShown(TAB));
    expect(result.current).toBe(true);

    await act(() => useFloatingChatStore.getState().expand());
    expect(result.current).toBe(false);

    await act(() => useFloatingChatStore.getState().setChatShown(true));
    await act(() => useFloatingChatStore.getState().collapse());
    expect(result.current).toBe(false);

    await act(() => useFloatingChatStore.getState().setChatShown(false));
    expect(result.current).toBe(true);
  });

  it.each([
    [['logged-in', 'onboarding'], false],
    [['logged-in', 'feedback-request'], false],
    [['auth'], false],
    [['logged-in', 'search'], true],
    [['logged-in', 'article-detail'], true],
  ])('on %j: %s', async (segments, expected) => {
    await hydrateMeraButtonCorner();
    const { result } = await renderHook(() => useShown(segments));
    expect(result.current).toBe(expected);
  });

  it('the keyboard hides it on a tab and on Search, not on an article', async () => {
    await hydrateMeraButtonCorner();
    expect(await (await renderHook(() => useShown(TAB, { keyboardUp: true }))).result.current).toBe(false);
    expect(await (await renderHook(() => useShown(['logged-in', 'search'], { keyboardUp: true }))).result.current).toBe(false);
    expect(await (await renderHook(() => useShown(['logged-in', 'search']))).result.current).toBe(true);
    expect(await (await renderHook(() => useShown(['logged-in', 'article-detail'], { keyboardUp: true }))).result.current).toBe(true);
  });
});

describe('what a tap opens', () => {
  it('on an article page the real store opens Mera on that article', () => {
    const context = buttonContextFor('article', { articleId: 'a1', title: 'Headline' });
    expect(context).toBeDefined();

    openMeraChat(context!);

    const state = useFloatingChatStore.getState();
    expect(state.isExpanded).toBe(true);
    expect(state.context).toEqual({
      kind: 'article-suggestion',
      articleId: 'a1',
      suggestionId: undefined,
      articleTitle: 'Headline',
    });
  });

  it('on a tab there is no override, so the page decides', () => {
    expect(buttonContextFor('tab', { articleId: 'a1' })).toBeUndefined();
  });
});
