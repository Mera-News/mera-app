// The Stories page at its seam: the real screen, hook, follow writer and tracked-story service on the
// in-memory database, with the real app sheet host and follow-trending sheet. Faked: today's hottest stories
// (useAppHotTopics, the Follow sheet's source), the Follow a story opener, the scheduler's trigger (no feed sync runs) and the toast host (observed). Covers
// the empty page at natural height ("+ Follow a story" is the header's: stories-header.test), Trending rows minus what is followed, a tap
// that opens the follow preview sheet (Done keeps the story, Cancel leaves none) and a failed follow.
import i18next from 'i18next';
import React from 'react';
import { take } from 'rxjs';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { GestureHandlerRootView } from 'react-native-gesture-handler';

import AppSheetHost from '@/components/custom/sheets/AppSheetHost';
import { useAppSheet } from '@/components/custom/sheets/sheet-store';
import TrackedStoriesScreen from '@/components/custom/tracked-stories/TrackedStoriesScreen';
import * as geo from '@/lib/database/services/geo-derivation-service';
import { observeActive, trackStory } from '@/lib/database/services/tracked-story-service';
import * as answers from '@/lib/onboarding-data/answers';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { beginSetup, endSetup } from '@/lib/setup/setup-store';
import { toastManager } from '@/lib/toast-manager';
import { setStoryKeepFor } from '@/lib/tracking/track-actions';
import { initI18nEn } from '@/test/helpers';
import { quietLogger, settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    const R = jest.requireActual('react');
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
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
// The story's news: no sync runs here, so the preview reports it came back at once (the footer waits for it).
jest.mock('@/components/custom/sheets/SheetFollowed', () => {
    const R = jest.requireActual('react');
    const { Text } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: function MockSheetFollowed({ label, onFetched }: { label: string; onFetched?: (f: boolean) => void }) {
            R.useEffect(() => onFetched?.(true), [onFetched]);
            return R.createElement(Text, null, `Following ${label}`);
        },
    };
});
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireActual('react-native-reanimated/mock');
    return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => false };
});
let mockTrending: string[] = [];
let mockTrendingSettled = true;
let mockYear: { name: string; searchText: string }[] = [];
const mockHotCountry = jest.fn();
jest.mock('@/components/custom/onboarding/flow/hot-topics', () => ({
    useTrendingNow: (country: string | null) => {
        mockHotCountry(country);
        return { rows: mockTrending, settled: mockTrendingSettled };
    },
    useTrendingThisYear: () => mockYear,
}));

let undo: jest.SpyInstance;
const page = () => (
    <GestureHandlerRootView>
        <TrackedStoriesScreen />
        <AppSheetHost />
    </GestureHandlerRootView>
);
const activeTexts = async () => (await observeActive().pipe(take(1)).toPromise() ?? []).map((r) => r.topicText);
let error: jest.SpyInstance;
beforeAll(initI18nEn);
beforeEach(() => {
    useAppSheet.setState({ sheet: null, closing: false });
    quietLogger();
    mockTrending = ['Strike at Rotterdam port', 'ECB rate decision'];
    mockTrendingSettled = true;
    mockYear = [];
    jest.spyOn(AppScheduler, 'trigger').mockResolvedValue('started' as never);
    jest.spyOn(geo, 'runGeoDerivationSweep').mockResolvedValue({ ran: false } as never);
    undo = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined);
    error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
});
afterEach(async () => {
    await act(async () => endSetup());
    await settleWrites();
    jest.restoreAllMocks();
});

const trendingTitles = () => screen.queryAllByTestId(/^stories-trending-\d+$/).map((n) => n.props.accessibilityLabel as string);

it('an empty page: the empty text sits at natural height, then Trending now', async () => {
    await render(<TrackedStoriesScreen />);
    expect(screen.getByTestId('tracked-stories-empty')).toBeTruthy();
    expect(screen.getByTestId('tracked-stories-learn')).toBeTruthy();
    expect(screen.queryByTestId('tracked-stories-empty-open')).toBeNull();
    expect(await screen.findByTestId('stories-trending-title')).toHaveTextContent('Trending now');
    expect(trendingTitles()).toEqual([
        'Follow Strike at Rotterdam port, Suggested by Mera',
        'Follow ECB rate decision, Suggested by Mera',
    ]);
});

it('a story already followed is not offered in Trending; nothing to offer hides the section', async () => {
    await trackStory({ articleId: 'a1', title: 'Port strike', originSurface: 'chat', topicText: 'ECB rate decision' });
    await render(<TrackedStoriesScreen />);
    await waitFor(() => expect(trendingTitles()).toEqual(['Follow Strike at Rotterdam port, Suggested by Mera']));
    mockTrending = ['ECB rate decision'];
    await screen.rerender(<TrackedStoriesScreen />);
    await waitFor(() => expect(screen.queryByTestId('stories-trending-title')).toBeNull());
});

it.each([
    ['en', 'updated just now'],
    ['de', 'aktualisiert gerade eben'],
    ['tr', 'Az önce güncellendi'], // the time leads, so it keeps its capital
])('the time inside "updated ..." has a small letter in %s', async (language, line) => {
    await trackStory({
        articleId: 'a1', title: 'Port strike', originSurface: 'chat', topicText: 'ECB rate decision',
        initialSnapshot: { articleId: 'a1', title: 'Port strike', pubDateMs: Date.now() } as never,
    });
    i18next.addResourceBundle(language, 'translation', require(`@/lib/locales/${language}.json`), true, true);
    await i18next.changeLanguage(language);
    await render(<TrackedStoriesScreen />);
    expect(await screen.findByText(new RegExp(`· ${line}$`))).toBeTruthy();
    await act(async () => void (await i18next.changeLanguage('en')));
});

it('a story with no articles yet says when it was followed, not when it was updated', async () => {
    await trackStory({ articleId: '', title: '', originSurface: 'chat', topicText: 'ECB rate decision' });
    await render(<TrackedStoriesScreen />);
    expect(await screen.findByText(/^Followed since /)).toBeTruthy();
    expect(screen.queryByText(/^updated /)).toBeNull();
});

it('in setup a tap on a story says it opens later; it is still text to a screen reader, and its minus is its own', async () => {
    const info = jest.spyOn(toastManager, 'showInfo').mockImplementation(() => undefined);
    beginSetup('user-1');
    await trackStory({ articleId: 'a1', title: 'Port strike', originSurface: 'chat', topicText: 'ECB rate decision' });
    await render(page());
    const card = await screen.findByTestId(/^story-locked-/);
    expect(card.props.accessible).toBe(false);
    await fireEvent.press(card);
    expect(info.mock.calls.map(([line]) => line)).toEqual(['You can open this story after setup.']);
    await fireEvent.press(screen.getByTestId(/^tracked-story-unfollow-/));
    expect(info).toHaveBeenCalledTimes(1);
});

const tapFirstTrending = async () => {
    await render(page());
    await screen.findByTestId('stories-trending-0');
    await act(async () => fireEvent.press(screen.getByTestId('stories-trending-0')));
    await screen.findByTestId('sheet-follow-trending');
    await screen.findByTestId('sheet-follow-trending-done');
};

it('a tap opens the preview sheet: the story is followed and leaves Trending, no Undo toast', async () => {
    await tapFirstTrending();
    expect(screen.getByText('Following Strike at Rotterdam port')).toBeTruthy();
    expect(await activeTexts()).toEqual(['Strike at Rotterdam port']);
    await waitFor(() => expect(trendingTitles()).toEqual(['Follow ECB rate decision, Suggested by Mera']));
    expect(undo).not.toHaveBeenCalled();
});

it('Done closes the sheet and the story stays followed', async () => {
    await tapFirstTrending();
    await act(async () => fireEvent.press(screen.getByTestId('sheet-follow-trending-done')));
    await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
    expect(await activeTexts()).toEqual(['Strike at Rotterdam port']);
    expect(trendingTitles()).toEqual(['Follow ECB rate decision, Suggested by Mera']);
});

it('Cancel closes the sheet, leaves no followed story and the row is back in Trending', async () => {
    await tapFirstTrending();
    await act(async () => fireEvent.press(screen.getByTestId('sheet-follow-trending-cancel')));
    await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
    expect(await activeTexts()).toEqual([]);
    await waitFor(() => expect(trendingTitles()).toHaveLength(2));
});

it("a follow that could not be saved says so, closes the sheet and keeps the row", async () => {
    jest.spyOn(answers, 'followOnboardingStory').mockResolvedValue('skipped');
    await render(page());
    await screen.findByTestId('stories-trending-0');
    await act(async () => fireEvent.press(screen.getByTestId('stories-trending-0')));
    await waitFor(() => expect(error).toHaveBeenCalledWith("Couldn't follow that. Try another.", ''));
    await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
    expect(undo).not.toHaveBeenCalled();
    expect(trendingTitles()).toHaveLength(2);
});

describe('Trending this year', () => {
    const yearRows = () => screen.queryAllByTestId(/^stories-year-\d+$/).map((n) => n.props.accessibilityLabel as string);
    const GAZA = { name: 'Oorlog in Gaza', searchText: 'Gaza war' };
    const HOUSING = { name: 'Woningcrisis', searchText: 'Dutch housing shortage' };

    it('sits under Trending now, without what is followed or already trending', async () => {
        await trackStory({ articleId: 'a1', title: 'Housing', originSurface: 'chat', topicText: 'Dutch housing shortage' });
        mockYear = [GAZA, HOUSING, { name: 'ECB rates', searchText: 'ECB rate decision' }];
        await render(<TrackedStoriesScreen />);
        expect(await screen.findByTestId('stories-year-title')).toHaveTextContent('Trending this year');
        await waitFor(() => expect(yearRows()).toEqual(['Follow Oorlog in Gaza, Suggested by Mera']));
        const all = screen.getAllByTestId(/^stories-(trending|year)-title$/).map((n) => n.props.testID);
        expect(all).toEqual(['stories-trending-title', 'stories-year-title']);
    });

    it('waits for Trending now, so nothing is pushed down later, and is absent with no list', async () => {
        mockTrending = [];
        mockTrendingSettled = false;
        mockYear = [GAZA];
        await render(<TrackedStoriesScreen />);
        await screen.findByTestId('tracked-stories-list');
        await settleWrites();
        expect(screen.queryByTestId('stories-year-title')).toBeNull();
        mockTrendingSettled = true;
        await screen.rerender(<TrackedStoriesScreen />);
        expect(await screen.findByTestId('stories-year-title')).toBeTruthy();
        mockYear = [];
        await screen.rerender(<TrackedStoriesScreen />);
        expect(screen.queryByTestId('stories-year-title')).toBeNull();
    });

    it('a tap follows the English search text under the name on screen', async () => {
        mockYear = [GAZA];
        await render(page());
        await screen.findByTestId('stories-year-0');
        await act(async () => fireEvent.press(screen.getByTestId('stories-year-0')));
        await screen.findByTestId('sheet-follow-trending-done');
        expect(await activeTexts()).toEqual(['Gaza war']);
        expect(screen.getByText('Following Oorlog in Gaza')).toBeTruthy();
        await waitFor(() => expect(yearRows()).toEqual([]));
    });
});

describe('the keep tag on a row', () => {
    const rowLabel = (topic: string) =>
        screen.getAllByRole('button').map((n) => n.props.accessibilityLabel as string | undefined).find((l) => l?.startsWith(topic)) ?? '';

    it('shows only for a setting other than 2 days, in the meta line and the spoken label, and follows a change', async () => {
        await trackStory({ articleId: 'a1', title: 'One', originSurface: 'chat', topicText: 'Harbour bridge repairs' });
        await trackStory({ articleId: 'a2', title: 'Two', originSurface: 'chat', topicText: 'Tram line extension', keepFor: '1w' });
        const kept = await trackStory({ articleId: 'a3', title: 'Three', originSurface: 'chat', topicText: 'Canal clean up', keepFor: 'always' });
        await render(<TrackedStoriesScreen />);
        await waitFor(() => expect(rowLabel('Canal clean up')).toContain('Keeps articles always'));

        expect(rowLabel('Tram line extension')).toContain('Keeps articles for 1 week');
        expect(rowLabel('Harbour bridge repairs')).not.toMatch(/Keeps articles/);
        expect(screen.getAllByText(/· 1 week$/)).toHaveLength(1);
        expect(screen.getAllByText(/· Always$/)).toHaveLength(1);
        expect(screen.queryByText(/· 2 days$/)).toBeNull();

        // A change made elsewhere (the story page) reaches the row: keep_for is a watched column.
        await act(async () => {
            await setStoryKeepFor(kept.id, '1m');
        });
        await waitFor(() => expect(rowLabel('Canal clean up')).toContain('Keeps articles for 1 month'));
        expect(screen.queryByText(/· Always$/)).toBeNull();
    });
});
