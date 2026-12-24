// The Follow a story sheet and the ••• Follow this story sheet at their seam: the real host, store, tall sheet,
// follow step and ••• menu hook on the in-memory database. The model calls and the headline fetch are faked at
// their seams (flow/deps, news-fetch) and the story writers observed, as the onboarding suites do. Covers:
// today's hottest stories as rows, a tap that follows with no onboarding slot and stays open on "Following",
// the article as a card with Mera's versions of its story, the headline when Mera has none, and the ••• menu
// opening the sheet for a story nobody follows yet. After a pick: the story's news under "Following", and Cancel
// (one step back) unfollows and brings the rows back. "Something else?" on the article sheet opens the free-text
// follow; ••• on a followed story offers "Follow another angle".
import React from 'react';
import { router } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react-native';

import { feedbackSubjectFromSuggestion, type FeedbackSubject } from '@/components/custom/cards/feedback-subject';
import { useArticleMenu } from '@/components/custom/cards/use-article-menu';
import { resetAppHotTopics } from '@/components/custom/onboarding/flow/hot-topics';
import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import FollowStep from '@/components/custom/onboarding/steps/FollowStep';
import AppSheetHost from '@/components/custom/sheets/AppSheetHost';
import { openFollowArticleSheet, openFollowSheet, openFollowTrendingSheet, dismissAppSheet, useAppSheet } from '@/components/custom/sheets/sheet-store';
import { trackStory } from '@/lib/database/services/tracked-story-service';
import { toastManager } from '@/lib/toast-manager';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { initI18nEn, signInFixtureAccount } from '@/test/helpers';
import { STORY_KEEP_FOR_VALUES } from '@/lib/tracking/story-keep';
import { openChoiceMenu } from '@/test/integration/feed/nav/choice-menu-support';
import { seedSuggestion } from '@/test/integration/feed/detail/seed';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const R = jest.requireActual('react');
    const { View } = jest.requireActual('react-native');
    const MockModal = ({ visible, children, onDismiss }: { visible: boolean; children: React.ReactNode; onDismiss?: () => void }) => {
        const was = R.useRef(visible);
        R.useEffect(() => {
            if (was.current && !visible) onDismiss?.();
            was.current = visible;
        }, [visible, onDismiss]);
        return visible ? <View>{children}</View> : null;
    };
    return { __esModule: true, default: MockModal };
});
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireActual('react-native-reanimated/mock');
    return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => false };
});

type Hints = { country: { code: string }; headlines: string[] };
const mockHints = jest.fn(async (_input: Hints): Promise<string[] | null> => ['Strike at Rotterdam port', 'ECB rate decision']);
type Follow = { label: string; search: string; own?: boolean };
const mockComplete = jest.fn(async (_input: { typed: string }): Promise<Follow[] | null> => null);
const mockFollow = jest.fn(async (_s: { label: string; searchText: string }) => 'followed' as const);
const mockUnfollow = jest.fn(async (_search: string) => true);
const mockWriteSlot = jest.fn(async () => undefined);
const mockStoryId = jest.fn(async (_search: string): Promise<string | null> => 'story-1');
type NewsGroup = { key: string; kind: 'follow'; storyId: string; subject: string; status: string; cards: unknown[]; createdAt: number };
let mockGroups: NewsGroup[] = [];
const mockSetKeep = jest.fn(async (_id: string, _keepFor: string) => true);
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    warmWorldStories: () => undefined,
    suggestFollowIdeas: async (input: Hints) => {
        const rows = (await mockHints(input))?.map((label) => ({ label, search: label }));
        return rows ? { rows, complete: true } : null;
    },
    completeFollow: (input: { typed: string }) => mockComplete(input),
    followOnboardingStory: (s: { label: string; searchText: string }) => mockFollow(s),
    unfollowOnboardingStory: (search: string) => mockUnfollow(search),
    followedStoryId: (search: string) => mockStoryId(search),
    useOnboardingNews: () => ({ groups: mockGroups, anyLoading: false, shownHeadlineTitles: () => [] }),
    writeSlot: () => mockWriteSlot(),
    useOnboardingCounts: () => ({ country: 'NL', follows: 3, facts: 3, sources: 0 }),
    setStoryKeepFor: (id: string, keepFor: string) => mockSetKeep(id, keepFor),
}));
jest.mock('@/lib/onboarding-data/news-fetch', () => ({
    ...jest.requireActual('@/lib/onboarding-data/news-fetch'),
    useHeadlineGroup: (code: string | null, enabled = true) =>
        enabled
            ? { status: 'ready', articles: code ? [{ _id: 'nl-1', title: 'Havenstaking Rotterdam' }] : [{ _id: 'w-1', title: 'Rates held' }], retry: () => undefined }
            : { status: 'loading', articles: [], retry: () => undefined },
}));
const mockTrack = jest.fn(async (_subject: FeedbackSubject, _scope: object) => 'followed' as const);
jest.mock('@/lib/tracking/track-actions', () => ({
    ...jest.requireActual('@/lib/tracking/track-actions'),
    trackStoryWithProposal: (subject: FeedbackSubject, scope: object) => mockTrack(subject, scope),
}));

const tree = () => (
    <GestureHandlerRootView>
        <AppSheetHost />
    </GestureHandlerRootView>
);
const SUBJECT: FeedbackSubject = {
    origin: 'article',
    surface: 'for_you',
    articleId: 'a-gaza',
    title: 'Talks on a Gaza ceasefire resume in Cairo',
    publicationName: 'NOS',
    countryCode: 'NLD',
    pubDate: '2026-12-17T08:00:00Z',
};

/** Open a sheet and let the model call's timer land inside act (React drops a timer's update outside it). */
const openSheet = async (open: () => void) => {
    await act(async () => open());
    await act(() => new Promise((r) => setTimeout(r, 100)));
};

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(() => {
    useAppSheet.setState({ sheet: null, closing: false });
    resetAppHotTopics();
    for (const m of [mockHints, mockComplete, mockFollow, mockUnfollow, mockWriteSlot, mockTrack, mockStoryId, mockSetKeep]) m.mockClear();
    mockComplete.mockResolvedValue(null);
    // The story's news already came back empty, so the footer shows; a test of the wait sets 'loading'.
    mockGroups = [{ key: 'follow:story-1', kind: 'follow', storyId: 'story-1', subject: 'x', status: 'empty', createdAt: 1, cards: [] }];
});

describe('Follow a story', () => {
    it('offers today’s hottest stories; a tap follows with no onboarding slot and stays open on "Following"', async () => {
        await render(tree());
        await openSheet(openFollowSheet);
        expect(await screen.findByText('I want to follow', { includeHiddenElements: true })).toBeTruthy();
        expect(screen.getByTestId('onboarding-follow-field-input').props.placeholder).toBe('A story to follow');
        const row = await screen.findByTestId('onboarding-follow-hot-0');
        expect(row.props.accessibilityLabel).toMatch(/^Strike at Rotterdam port/);
        expect(mockHints.mock.calls[0][0].headlines).toEqual(['Havenstaking Rotterdam']);

        await act(async () => fireEvent.press(row));
        expect(mockFollow).toHaveBeenCalledWith({ label: 'Strike at Rotterdam port', searchText: 'Strike at Rotterdam port' });
        expect(await screen.findByText('Following Strike at Rotterdam port')).toBeTruthy();
        expect(screen.getByTestId('sheet-follow-followed')).toBeTruthy();
        expect(mockWriteSlot).not.toHaveBeenCalled();
        expect(mockUnfollow).not.toHaveBeenCalled();

        await act(async () => fireEvent.press(await screen.findByTestId('sheet-follow-done')));
        await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
    });

    it('after a pick shows the story’s fetched news under "Following", as onboarding’s follow step does', async () => {
        mockGroups = [
            {
                key: 'follow:story-1',
                kind: 'follow',
                storyId: 'story-1',
                subject: 'ECB rate decision',
                status: 'ready',
                createdAt: 1,
                cards: [
                    {
                        kind: 'row',
                        key: 'row:ecb-1',
                        suggestion: { _id: 'ecb-1', title_en: 'ECB holds rates at 2%', publication_name: 'NOS', language_code: 'en', country_code: 'NLD', createdAt: '2026-12-18T08:00:00Z' },
                    },
                ],
            },
        ];
        await render(tree());
        await openSheet(openFollowSheet);
        await act(async () => fireEvent.press(await screen.findByTestId('onboarding-follow-hot-1')));
        expect(await screen.findByText('Following ECB rate decision')).toBeTruthy();
        expect(mockStoryId).toHaveBeenCalledWith('ECB rate decision');
        expect(await screen.findByTestId('onboarding-card-row:ecb-1')).toBeTruthy();
        expect(screen.getByText('ECB holds rates at 2%', { includeHiddenElements: true })).toBeTruthy();
        expect(screen.queryByTestId('sheet-follow-add-another')).toBeNull();
    });

    it('while the story’s news is on its way the follow loader shows in the card area', async () => {
        mockGroups = [{ key: 'follow:story-1', kind: 'follow', storyId: 'story-1', subject: 'x', status: 'loading', createdAt: 1, cards: [] }];
        await render(tree());
        await openSheet(openFollowSheet);
        await act(async () => fireEvent.press(await screen.findByTestId('onboarding-follow-hot-0')));
        expect(await screen.findByTestId('onboarding-news-loading')).toBeTruthy();
    });

    it('Cancel goes one step back: the follow is undone and today’s stories are back; Mera is asked once per country', async () => {
        await render(tree());
        await openSheet(openFollowSheet);
        await act(async () => fireEvent.press(await screen.findByTestId('onboarding-follow-hot-1')));
        await act(async () => fireEvent.press(await screen.findByTestId('sheet-follow-cancel')));
        expect(mockUnfollow).toHaveBeenCalledWith('ECB rate decision');
        expect(await screen.findByTestId('onboarding-follow-hot-1')).toBeTruthy();
        expect(screen.getByTestId('onboarding-follow-field-input').props.value).toBe('');
        expect(screen.queryByTestId('sheet-follow-cancel')).toBeNull();
        await act(async () => fireEvent.press(screen.getByTestId('sheet-follow-scrim', { includeHiddenElements: true })));
        await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());

        await openSheet(openFollowSheet);
        expect(await screen.findByTestId('onboarding-follow-hot-0')).toBeTruthy();
        expect(mockHints).toHaveBeenCalledTimes(1);
    });
});

describe('Follow this story, from an article', () => {
    it('shows the article as a card and Mera’s versions without the own row; a tap follows from the article', async () => {
        mockComplete.mockResolvedValue([
            { label: SUBJECT.title, search: SUBJECT.title, own: true },
            { label: 'Gaza ceasefire talks', search: 'gaza ceasefire talks' },
            { label: 'Egypt as mediator in Gaza', search: 'egypt gaza mediation' },
        ]);
        await render(tree());
        await openSheet(() => openFollowArticleSheet(SUBJECT));
        expect(await screen.findByTestId('sheet-follow-article-card')).toBeTruthy();
        expect(screen.getByText('Pick the one you mean.')).toBeTruthy();
        const first = await screen.findByTestId('sheet-follow-article-pick-0');
        expect(first.props.accessibilityLabel).toMatch(/^Gaza ceasefire talks/);
        expect(screen.queryByTestId('sheet-follow-article-pick-2')).toBeNull();
        expect(mockComplete.mock.calls[0][0].typed).toBe(SUBJECT.title);

        await act(async () => fireEvent.press(first));
        expect(mockTrack).toHaveBeenCalledWith(SUBJECT, { label: 'Gaza ceasefire talks', searchText: 'gaza ceasefire talks', labelLanguage: 'en' });
        expect(await screen.findByText('Following Gaza ceasefire talks')).toBeTruthy();
        expect(screen.getByTestId('sheet-follow-article-followed')).toBeTruthy();
        expect(await screen.findByTestId('sheet-follow-article-done')).toBeTruthy();
        expect(screen.getByTestId('sheet-follow-article-followed-news')).toBeTruthy();

        // Cancel: the follow goes and the article's rows are back.
        await act(async () => fireEvent.press(screen.getByTestId('sheet-follow-article-cancel')));
        expect(mockUnfollow).toHaveBeenCalledWith('gaza ceasefire talks');
        expect(await screen.findByTestId('sheet-follow-article-pick-0')).toBeTruthy();
    });

    it('"Something else?" rests above the rows; a tap opens the free-text follow in the same sheet', async () => {
        await render(tree());
        await openSheet(() => openFollowArticleSheet(SUBJECT));
        const other = await screen.findByTestId('sheet-follow-article-something-else');
        expect(other.props.accessibilityLabel).toBe('Something else?');
        await act(async () => fireEvent.press(other));
        expect(await screen.findByTestId('onboarding-follow-field-input')).toBeTruthy();
        expect(screen.getByTestId('onboarding-follow-field-input').props.autoFocus).toBe(true);
        expect(screen.queryByTestId('sheet-follow-article-card')).toBeNull();
        expect(await screen.findByTestId('onboarding-follow-hot-0')).toBeTruthy();
    });

    it('with no answer from Mera the one row is the headline', async () => {
        await render(tree());
        await openSheet(() => openFollowArticleSheet(SUBJECT));
        const row = await screen.findByTestId('sheet-follow-article-pick-0');
        expect(row.props.accessibilityLabel).toBe(SUBJECT.title);
        expect(screen.queryByTestId('sheet-follow-article-pick-1')).toBeNull();
        await act(async () => fireEvent.press(row));
        expect(mockTrack).toHaveBeenCalledWith(SUBJECT, { label: SUBJECT.title, searchText: SUBJECT.title, labelLanguage: 'en' });
    });

    it('••• Follow this story on a story nobody follows opens the sheet, never the chat', async () => {
        await signInFixtureAccount();
        const suggestion = await seedSuggestion({ _id: 'menu-follow-sheet' });
        const subject = feedbackSubjectFromSuggestion(suggestion, 'for_you');
        const { result } = await renderHook(() => useArticleMenu({ subject }));
        await act(() => result.current.openFollow());
        expect(useAppSheet.getState().sheet).toEqual({ kind: 'follow-article', subject });
        expect(useFloatingChatStore.getState().isExpanded).toBe(false);
    });

    it('••• Follow on a followed story keeps Go to story and adds Follow another angle, which opens Follow a story', async () => {
        await signInFixtureAccount();
        const suggestion = await seedSuggestion({ _id: 'menu-angle' });
        await trackStory({ articleId: 'menu-angle', title: 'English headline', originSurface: 'for_you' });
        const subject = feedbackSubjectFromSuggestion(suggestion, 'for_you');
        const menu: { current: ReturnType<typeof useArticleMenu> | null } = { current: null };
        const Host = () => {
            const m = useArticleMenu({ subject });
            menu.current = m;
            return <>{m.element}</>;
        };
        await render(
            <GestureHandlerRootView>
                <Host />
            </GestureHandlerRootView>,
        );
        await act(() => menu.current!.open());
        await waitFor(() => expect(menu.current!.tracked).toBe(true));
        await act(() => menu.current!.openFollow());
        expect(screen.getByTestId('already-tracking-go', { includeHiddenElements: true })).toBeTruthy();
        const angle = screen.getByTestId('already-tracking-another-angle', { includeHiddenElements: true });
        expect(screen.getByText('Follow another angle', { includeHiddenElements: true })).toBeTruthy();
        await act(async () => fireEvent.press(angle));
        await waitFor(() => expect(useAppSheet.getState().sheet).toEqual({ kind: 'follow' }));
    });
});

describe('Follow a trending story', () => {
    it('follows once, hides the footer until the save lands, then Done closes and keeps the story', async () => {
        let resolve!: (v: 'followed') => void;
        mockFollow.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
        await render(tree());
        await act(async () => openFollowTrendingSheet('ECB rate decision'));
        await act(() => new Promise((r) => setTimeout(r, 50)));
        expect(mockFollow).toHaveBeenCalledTimes(1);
        expect(mockFollow).toHaveBeenCalledWith({ label: 'ECB rate decision', searchText: 'ECB rate decision' });
        expect(screen.getByTestId('sheet-follow-trending')).toBeTruthy();
        expect(screen.queryByTestId('sheet-follow-trending-done', { includeHiddenElements: true })).toBeNull();
        await act(async () => resolve('followed'));
        expect(await screen.findByText('Following ECB rate decision')).toBeTruthy();
        expect(await screen.findByTestId('sheet-follow-trending-done')).toBeTruthy();
        // With the buttons in, the list ends above them again.
        expect(StyleSheet.flatten(screen.getByTestId('sheet-follow-trending-body').props.style).marginBottom).toBeUndefined();
        expect(screen.getByTestId('sheet-follow-trending-body').props.contentContainerStyle).toEqual(expect.arrayContaining([{ paddingBottom: 16 }]));
        await act(async () => fireEvent.press(await screen.findByTestId('sheet-follow-trending-done')));
        await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
        expect(mockUnfollow).not.toHaveBeenCalled();
        expect(mockFollow).toHaveBeenCalledTimes(1);
    });

    it('while the news is on its way: the moving mark, and no Cancel or Done; a swipe still cancels', async () => {
        mockGroups = [{ key: 'follow:story-1', kind: 'follow', storyId: 'story-1', subject: 'x', status: 'loading', createdAt: 1, cards: [] }];
        await render(tree());
        await act(async () => openFollowTrendingSheet('ECB rate decision'));
        expect(await screen.findByText('Following ECB rate decision')).toBeTruthy();
        expect(await screen.findByTestId('onboarding-news-loading')).toBeTruthy();
        expect(screen.queryByTestId('sheet-follow-trending-done', { includeHiddenElements: true })).toBeNull();
        expect(screen.queryByTestId('sheet-follow-trending-cancel', { includeHiddenElements: true })).toBeNull();
        // The run reaches the sheet's bottom edge: the body takes the sheet's own bottom padding while there are no
        // buttons, and the run takes the body's. No height of its own, so any phone, text size or title length holds.
        const flat = (id: string, prop: 'style' | 'contentContainerStyle' = 'style') => StyleSheet.flatten(screen.getByTestId(id).props[prop]);
        const sheetEdge = flat('sheet-follow-trending-content').paddingBottom;
        expect(sheetEdge).toBeGreaterThan(0);
        expect(flat('sheet-follow-trending-body').marginBottom).toBe(-sheetEdge);
        const bodyEnd = flat('sheet-follow-trending-body', 'contentContainerStyle');
        expect(bodyEnd).toMatchObject({ flexGrow: 1, paddingBottom: 16 + sheetEdge });
        for (const id of ['sheet-follow-trending-followed', 'sheet-follow-trending-followed-news', 'news-run-root', 'news-area']) {
            expect(flat(id).flexGrow).toBe(1);
            expect(flat(id).height).toBeUndefined();
        }
        expect(flat('news-run-root').marginBottom).toBe(-bodyEnd.paddingBottom);
        expect(flat('onboarding-news-loading').bottom).toBe(bodyEnd.paddingBottom);
        await act(async () => dismissAppSheet());
        await waitFor(() => expect(mockUnfollow).toHaveBeenCalledWith('ECB rate decision'));
    });

    it('Cancel unfollows what the sheet made and closes', async () => {
        await render(tree());
        await act(async () => openFollowTrendingSheet('ECB rate decision'));
        await act(async () => fireEvent.press(await screen.findByTestId('sheet-follow-trending-cancel')));
        await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
        expect(mockUnfollow).toHaveBeenCalledWith('ECB rate decision');
    });

    it('an already followed story is never deleted by Cancel', async () => {
        mockFollow.mockResolvedValueOnce('already' as never);
        await render(tree());
        await act(async () => openFollowTrendingSheet('ECB rate decision'));
        await act(async () => fireEvent.press(await screen.findByTestId('sheet-follow-trending-cancel')));
        await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
        expect(mockUnfollow).not.toHaveBeenCalled();
    });

    it('a failed delete says so and still closes', async () => {
        const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
        mockUnfollow.mockResolvedValueOnce(false);
        await render(tree());
        await act(async () => openFollowTrendingSheet('ECB rate decision'));
        await act(async () => fireEvent.press(await screen.findByTestId('sheet-follow-trending-cancel')));
        await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
        expect(error).toHaveBeenCalledTimes(1);
        error.mockRestore();
    });

    it('shows no "Following" and asks for no story until the save lands, then the story’s news', async () => {
        let resolve!: (v: 'followed') => void;
        mockFollow.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
        await render(tree());
        await act(async () => openFollowTrendingSheet('ECB rate decision'));
        await act(() => new Promise((r) => setTimeout(r, 50)));
        expect(screen.queryByText('Following ECB rate decision')).toBeNull();
        expect(mockStoryId).not.toHaveBeenCalled();
        await act(async () => resolve('followed'));
        expect(await screen.findByText('Following ECB rate decision')).toBeTruthy();
        await waitFor(() => expect(mockStoryId).toHaveBeenCalledWith('ECB rate decision'));
    });

    it('closing by the scrim after the save is a Cancel: the story is unfollowed', async () => {
        await render(tree());
        await act(async () => openFollowTrendingSheet('ECB rate decision'));
        await screen.findByTestId('sheet-follow-trending-done');
        await act(async () => fireEvent.press(screen.getByTestId('sheet-follow-trending-scrim', { includeHiddenElements: true })));
        await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
        expect(mockUnfollow).toHaveBeenCalledWith('ECB rate decision');
    });

    it('closing while the save runs undoes the late follow and leaves a later sheet open', async () => {
        let resolve!: (v: 'followed') => void;
        mockFollow.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
        await render(tree());
        await act(async () => openFollowTrendingSheet('ECB rate decision'));
        await act(async () => fireEvent.press(screen.getByTestId('sheet-follow-trending-scrim', { includeHiddenElements: true })));
        await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
        await openSheet(openFollowSheet);
        await act(async () => resolve('followed'));
        await waitFor(() => expect(mockUnfollow).toHaveBeenCalledWith('ECB rate decision'));
        expect(useAppSheet.getState()).toEqual({ sheet: { kind: 'follow' }, closing: false });
    });

    it('a save that fails after the sheet was closed toasts nothing and closes no later sheet', async () => {
        const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
        let resolve!: (v: 'skipped') => void;
        mockFollow.mockImplementationOnce(() => new Promise((r) => (resolve = r)) as never);
        await render(tree());
        await act(async () => openFollowTrendingSheet('ECB rate decision'));
        await act(async () => fireEvent.press(screen.getByTestId('sheet-follow-trending-scrim', { includeHiddenElements: true })));
        await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
        await openSheet(openFollowSheet);
        await act(async () => resolve('skipped'));
        await act(() => new Promise((r) => setTimeout(r, 50)));
        expect(useAppSheet.getState()).toEqual({ sheet: { kind: 'follow' }, closing: false });
        expect(error).not.toHaveBeenCalled();
        expect(mockUnfollow).not.toHaveBeenCalled();
        error.mockRestore();
    });

    it('Cancel carries no back chevron: it closes the sheet', async () => {
        await render(tree());
        await act(async () => openFollowTrendingSheet('ECB rate decision'));
        const cancel = await screen.findByTestId('sheet-follow-trending-cancel');
        // The chevron is an icon-font glyph: a second (hidden) Text in the button.
        expect(within(cancel).queryAllByText(/.+/, { includeHiddenElements: true })).toHaveLength(1);
    });

    it('a follow that could not be saved toasts and closes with nothing left', async () => {
        const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
        mockFollow.mockResolvedValueOnce('skipped' as never);
        await render(tree());
        await act(async () => openFollowTrendingSheet('ECB rate decision'));
        await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
        expect(error).toHaveBeenCalledWith("Couldn't follow that. Try another.", '');
        expect(mockUnfollow).not.toHaveBeenCalled();
        error.mockRestore();
    });
});

/** "Keep articles for" sits in the footer, above the row that holds Done. */
async function expectKeepChoiceAboveDone(sheet: string) {
    const choice = await screen.findByTestId(`${sheet}-keep-for`);
    const done = await screen.findByTestId(`${sheet}-done`);
    const footerTop = choice.parent!;
    const footerRow = done.parent!;
    const column = footerTop.parent!.children as unknown[];
    expect(column.indexOf(footerTop)).toBeLessThan(column.indexOf(footerRow));
    // A new follow keeps 2 days (the story is not in the database here, so the default shows).
    expect(within(choice).getByLabelText('Keep articles for, 2 days')).toBeTruthy();
    await openChoiceMenu(`${sheet}-keep-for`, STORY_KEEP_FOR_VALUES);
    expect(screen.getByTestId(`${sheet}-keep-for-2d`).props.accessibilityState).toMatchObject({ checked: true });
    await act(async () => fireEvent.press(screen.getByTestId(`${sheet}-keep-for-1w`)));
    expect(mockSetKeep).toHaveBeenCalledWith('story-1', '1w');
    await waitFor(() => expect(within(choice).getByLabelText('Keep articles for, 1 week')).toBeTruthy());
}

describe('Keep articles for', () => {
    it('Follow a story: above Done after a new follow; a tap sets it for that story', async () => {
        await render(tree());
        await openSheet(openFollowSheet);
        await act(async () => fireEvent.press(await screen.findByTestId('onboarding-follow-hot-0')));
        await expectKeepChoiceAboveDone('sheet-follow');
    });

    it('Follow this story, from an article: above Done after a new follow', async () => {
        await render(tree());
        await openSheet(() => openFollowArticleSheet(SUBJECT));
        await act(async () => fireEvent.press(await screen.findByTestId('sheet-follow-article-pick-0')));
        await expectKeepChoiceAboveDone('sheet-follow-article');
    });

    it('Follow a trending story: above Done after a new follow', async () => {
        await render(tree());
        await act(async () => openFollowTrendingSheet('ECB rate decision'));
        await expectKeepChoiceAboveDone('sheet-follow-trending');
    });

    it('the onboarding host offers no choice: its follow registers no keep search', async () => {
        const got: { action: ContinueAction | null } = { action: null };
        const registry = { set: (a: ContinueAction | null) => (got.action = a) };
        await render(
            <GestureHandlerRootView>
                <ContinueContext.Provider value={registry}>
                    <FollowStep
                        counts={{ country: 'NL', follows: 0, facts: 0, sources: 0 } as never}
                        onDone={() => undefined}
                        hotTopics={{ rows: [{ label: 'ECB rate decision', search: 'ECB rate decision' }], loading: false, fromMera: true } as never}
                    />
                </ContinueContext.Provider>
            </GestureHandlerRootView>,
        );
        await act(async () => fireEvent.press(await screen.findByTestId('onboarding-follow-hot-0')));
        await waitFor(() => expect(got.action?.enabled).toBe(true));
        expect(mockFollow).toHaveBeenCalledTimes(1);
        expect(got.action?.keepForSearch).toBeUndefined();
        expect(got.action?.onCancel).toBeUndefined();
    });

    it('a failed write puts the old value back', async () => {
        const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
        mockSetKeep.mockResolvedValueOnce(false);
        await render(tree());
        await act(async () => openFollowTrendingSheet('ECB rate decision'));
        await screen.findByTestId('sheet-follow-trending-keep-for');
        await openChoiceMenu('sheet-follow-trending-keep-for', STORY_KEEP_FOR_VALUES);
        await act(async () => fireEvent.press(screen.getByTestId('sheet-follow-trending-keep-for-always')));
        await waitFor(() => expect(error).toHaveBeenCalledTimes(1));
        expect(screen.getByLabelText('Keep articles for, 2 days')).toBeTruthy();
        error.mockRestore();
    });
});

describe('A follow that matches a story already followed', () => {
    /** "Already following in <story>" with the story as a link, the line under it, and no keep choice. */
    async function expectAlready(sheet: string, storyId: string, name: string) {
        const link = await screen.findByTestId(`${sheet}-already-story`);
        expect(link.props.accessibilityRole).toBe('link');
        expect(link.props.children).toBe(name);
        expect(screen.getByText("You'll get these stories there, or follow another angle.")).toBeTruthy();
        expect(screen.queryByTestId(`${sheet}-keep-for`)).toBeNull();
        expect(screen.queryByTestId(`${sheet}-followed`)).toBeNull();
        expect(await screen.findByTestId(`${sheet}-done`)).toBeTruthy();
        // The story's name closes the sheet and opens that story's page.
        await act(async () => fireEvent.press(link));
        await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
        expect(router.push).toHaveBeenCalledWith({ pathname: '/logged-in/story-timeline', params: { trackedStoryId: storyId } });
        expect(mockUnfollow).not.toHaveBeenCalled();
    }

    const typeOwn = async (words: string) => {
        await fireEvent.changeText(screen.getByTestId('onboarding-follow-field-input'), words);
        await act(() => new Promise((r) => setTimeout(r, 700)));
        await act(async () => fireEvent.press(await screen.findByTestId('onboarding-follow-pick-own')));
    };

    it('Follow a story: no second follow, the message points to the story', async () => {
        await signInFixtureAccount();
        // All three names differ: the message names the story as the Stories list and its page do.
        const { id } = await trackStory({
            articleId: 'bhopal-1',
            title: 'Article headline',
            topicText: 'Strike at Rotterdam port',
            llmHeadline: 'Bhopal',
            originSurface: 'for_you',
        });
        mockFollow.mockResolvedValueOnce('already' as never);
        await render(tree());
        await openSheet(openFollowSheet);
        // Mera offers only the story not followed yet; the reader types the other one.
        await waitFor(() => expect(screen.queryAllByTestId(/^onboarding-follow-hot-\d+$/)).toHaveLength(1));
        await typeOwn('strike at Rotterdam port');
        await expectAlready('sheet-follow', id, 'Bhopal');
    });

    it('Follow a story: Cancel goes back to the rows and leaves the earlier follow alone', async () => {
        await signInFixtureAccount();
        await trackStory({ articleId: 'bhopal-2', title: 'Bhopal', topicText: 'ECB rate decision', originSurface: 'for_you' });
        mockFollow.mockResolvedValueOnce('already' as never);
        await render(tree());
        await openSheet(openFollowSheet);
        await typeOwn('ECB rate decision');
        await screen.findByTestId('sheet-follow-already-story');
        await act(async () => fireEvent.press(screen.getByTestId('sheet-follow-cancel')));
        expect(await screen.findByTestId('onboarding-follow-pick-own')).toBeTruthy();
        expect(mockUnfollow).not.toHaveBeenCalled();
    });

    it('Follow a trending story: the message instead of the news', async () => {
        await signInFixtureAccount();
        const { id } = await trackStory({ articleId: 'ecb-1', title: 'ECB rates', topicText: 'ECB rate decision', originSurface: 'for_you' });
        mockFollow.mockResolvedValueOnce('already' as never);
        await render(tree());
        await act(async () => openFollowTrendingSheet('ECB rate decision'));
        // no headline: the topic, never the article's title
        await expectAlready('sheet-follow-trending', id, 'ECB rate decision');
    });

    it('Follow this story, from an article: the story that already holds the article', async () => {
        await signInFixtureAccount();
        const { id } = await trackStory({ articleId: SUBJECT.articleId, title: 'Gaza talks', originSurface: 'for_you' });
        mockTrack.mockResolvedValueOnce('already' as never);
        await render(tree());
        await openSheet(() => openFollowArticleSheet(SUBJECT));
        await act(async () => fireEvent.press(await screen.findByTestId('sheet-follow-article-pick-0')));
        await expectAlready('sheet-follow-article', id, 'Gaza talks');
    });
});
