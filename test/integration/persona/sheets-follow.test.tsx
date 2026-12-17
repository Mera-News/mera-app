// The Follow a story sheet and the ••• Follow this story sheet at their seam: the real host, store, tall sheet,
// follow step and ••• menu hook on the in-memory database. The model calls and the headline fetch are faked at
// their seams (flow/deps, news-fetch) and the story writers observed, as the onboarding suites do. Covers:
// today's hottest stories as rows, a tap that follows with no onboarding slot and stays open on "Following",
// the article as a card with Mera's versions of its story, the headline when Mera has none, and the ••• menu
// opening the sheet for a story nobody follows yet.
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';

import { feedbackSubjectFromSuggestion, type FeedbackSubject } from '@/components/custom/cards/feedback-subject';
import { useArticleMenu } from '@/components/custom/cards/use-article-menu';
import { resetAppHotTopics } from '@/components/custom/onboarding/flow/hot-topics';
import AppSheetHost from '@/components/custom/sheets/AppSheetHost';
import { openFollowArticleSheet, openFollowSheet, useAppSheet } from '@/components/custom/sheets/sheet-store';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { initI18nEn, signInFixtureAccount } from '@/test/helpers';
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
const mockUnfollow = jest.fn(async () => true);
const mockWriteSlot = jest.fn(async () => undefined);
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    suggestFollowHints: (input: Hints) => mockHints(input),
    completeFollow: (input: { typed: string }) => mockComplete(input),
    followOnboardingStory: (s: { label: string; searchText: string }) => mockFollow(s),
    unfollowOnboardingStory: () => mockUnfollow(),
    writeSlot: () => mockWriteSlot(),
    useOnboardingCounts: () => ({ country: 'NL', follows: 3, facts: 3, sources: 0 }),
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
    for (const m of [mockHints, mockComplete, mockFollow, mockUnfollow, mockWriteSlot, mockTrack]) m.mockClear();
    mockComplete.mockResolvedValue(null);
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

    it('Add another brings the blank back; Mera is asked once per country for the process', async () => {
        await render(tree());
        await openSheet(openFollowSheet);
        await act(async () => fireEvent.press(await screen.findByTestId('onboarding-follow-hot-1')));
        await act(async () => fireEvent.press(await screen.findByTestId('sheet-follow-add-another')));
        expect(await screen.findByTestId('onboarding-follow-field-input')).toBeTruthy();
        expect(screen.queryByTestId('sheet-follow-add-another')).toBeNull();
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
});
