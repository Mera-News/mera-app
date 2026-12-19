// The Stories page at its seam: the real screen, hook, follow writer and tracked-story service on the
// in-memory database, with the real app sheet host and follow-trending sheet. Faked: today's hottest stories
// (useAppHotTopics, the Follow sheet's source), the Follow a story opener, the scheduler's trigger (no feed sync runs) and the toast host (observed). Covers
// "+ Follow a story", the empty page at natural height, Trending rows minus what is followed, a tap
// that opens the follow preview sheet (Done keeps the story, Cancel leaves none) and a failed follow.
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
import { toastManager } from '@/lib/toast-manager';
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
const mockOpenFollowSheet = jest.fn();
jest.mock('@/components/custom/sheets/sheet-store', () => ({
    ...jest.requireActual('@/components/custom/sheets/sheet-store'),
    openFollowSheet: () => mockOpenFollowSheet(),
}));
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
// The story's news: no sync runs here, so the preview reports it came back at once (the footer waits for it).
jest.mock('@/components/custom/sheets/SheetFollowed', () => {
    const R = jest.requireActual('react');
    const { Text } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: ({ label, onFetched }: { label: string; onFetched?: (f: boolean) => void }) => {
            R.useEffect(() => onFetched?.(true), [onFetched]);
            return R.createElement(Text, null, `Following ${label}`);
        },
    };
});
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireActual('react-native-reanimated/mock');
    return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => false };
});
let mockHot: { rows: string[] | null; loading: boolean; fromMera: boolean } = { rows: null, loading: true, fromMera: false };
const mockHotCountry = jest.fn();
jest.mock('@/components/custom/onboarding/flow/hot-topics', () => ({
    useAppHotTopics: (country: string | null) => {
        mockHotCountry(country);
        return mockHot;
    },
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
    mockOpenFollowSheet.mockClear();
    mockHot = { rows: ['Strike at Rotterdam port', 'ECB rate decision'], loading: false, fromMera: true };
    jest.spyOn(AppScheduler, 'trigger').mockResolvedValue('started' as never);
    jest.spyOn(geo, 'runGeoDerivationSweep').mockResolvedValue({ ran: false } as never);
    undo = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined);
    error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
});
afterEach(async () => {
    await settleWrites();
    jest.restoreAllMocks();
});

const trendingTitles = () => screen.queryAllByTestId(/^stories-trending-\d+$/).map((n) => n.props.accessibilityLabel as string);

it('an empty page: Follow a story opens the sheet, the empty text sits at natural height, then Trending now', async () => {
    await render(<TrackedStoriesScreen />);
    await fireEvent.press(screen.getByTestId('stories-follow-story'));
    expect(mockOpenFollowSheet).toHaveBeenCalledTimes(1);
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
    mockHot = { rows: ['ECB rate decision'], loading: false, fromMera: true };
    await screen.rerender(<TrackedStoriesScreen />);
    await waitFor(() => expect(screen.queryByTestId('stories-trending-title')).toBeNull());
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
