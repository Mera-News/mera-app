// The Stories page at its seam: the real screen, hook, follow writer and tracked-story service on the
// in-memory database. Faked: today's hottest stories (useAppHotTopics, the Follow sheet's source), the
// sheet opener, the scheduler's trigger (no feed sync runs) and the toast host (observed). Covers
// "+ Follow a story", the empty page at natural height, Trending rows minus what is followed, a tap
// that follows and moves the story into the followed list, Undo, and a failed follow.
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import TrackedStoriesScreen from '@/components/custom/tracked-stories/TrackedStoriesScreen';
import * as geo from '@/lib/database/services/geo-derivation-service';
import { trackStory } from '@/lib/database/services/tracked-story-service';
import * as answers from '@/lib/onboarding-data/answers';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';
import { quietLogger, settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = require('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
const mockOpenFollowSheet = jest.fn();
jest.mock('@/components/custom/sheets/sheet-store', () => ({ openFollowSheet: () => mockOpenFollowSheet() }));
let mockHot: { rows: string[] | null; loading: boolean; fromMera: boolean } = { rows: null, loading: true, fromMera: false };
const mockHotCountry = jest.fn();
jest.mock('@/components/custom/onboarding/flow/hot-topics', () => ({
    useAppHotTopics: (country: string | null) => {
        mockHotCountry(country);
        return mockHot;
    },
}));

let undo: jest.SpyInstance;
let error: jest.SpyInstance;
beforeAll(initI18nEn);
beforeEach(() => {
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

it('a tap follows at once: the story joins the followed list, leaves Trending, and Undo unfollows it', async () => {
    await render(<TrackedStoriesScreen />);
    await screen.findByTestId('stories-trending-0');
    await fireEvent.press(screen.getByTestId('stories-trending-0'));
    await waitFor(() => expect(undo).toHaveBeenCalledTimes(1));
    expect(undo.mock.calls[0][0]).toMatchObject({ title: 'Following Strike at Rotterdam port', undoTestID: 'stories-follow-undo' });
    await waitFor(() => expect(screen.getByText('Strike at Rotterdam port')).toBeTruthy());
    expect(trendingTitles()).toEqual(['Follow ECB rate decision, Suggested by Mera']);

    expect(await undo.mock.calls[0][0].onUndo()).toBe(true);
    await waitFor(() => expect(trendingTitles()).toHaveLength(2));
    expect(screen.getByTestId('tracked-stories-empty')).toBeTruthy();
});

it("a follow that could not be saved says so and keeps the row", async () => {
    jest.spyOn(answers, 'followOnboardingStory').mockResolvedValue('skipped');
    await render(<TrackedStoriesScreen />);
    await screen.findByTestId('stories-trending-0');
    await fireEvent.press(screen.getByTestId('stories-trending-0'));
    await waitFor(() => expect(error).toHaveBeenCalledWith("Couldn't follow that. Try another.", ''));
    expect(undo).not.toHaveBeenCalled();
    expect(trendingTitles()).toHaveLength(2);
});
