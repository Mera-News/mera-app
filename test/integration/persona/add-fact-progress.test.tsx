// A fact card on About you from Add until its first news: each step comes from what the phone already
// holds (the topics status, the topics, the feed sync's times, the connection, the reading hold).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo } from 'react-native';

import { resetFeedRuns } from '@/components/custom/facts/use-feed-runs';
import ProfileHub from '@/components/custom/you/ProfileHub';
import { addFact, deleteFact } from '@/lib/database/services/fact-service';
import { beginTopicGeneration, completeTopicGeneration, failTopicGeneration } from '@/lib/database/services/topic-generation-status-service';
import { getByFact } from '@/lib/database/services/topic-service';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { useForYouStore } from '@/lib/stores/for-you-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { resetReadHold, setReadHold } from '@/lib/subscription/read-hold';
import { initI18nEn } from '@/test/helpers';

jest.mock('expo-router', () => ({
    ...jest.requireActual('expo-router/react-navigation'),
    router: { push: jest.fn(), back: jest.fn() },
    useIsFocused: () => true,
}));
jest.mock('@/components/custom/floating-chat/ChatSample', () => () => null);
const mockRetry = jest.fn(async () => undefined);
jest.mock('@/lib/chat-tools/tool-handlers', () => ({ retryTopicGeneration: (...a: unknown[]) => (mockRetry as jest.Mock)(...a) }));

const header = { scrollHandler: () => undefined, headerHeight: 0, hidden: { value: 0 }, reveal: () => undefined } as never;
const EMPTY = 'No stories for this fact in the last 48 hours yet.';

const pending = (statement: string) => addFact(statement, undefined, undefined, { topicsStatus: 'pending' });
const online = (isConnected: boolean) => act(async () => useNetworkStore.setState({ isConnected }));
const topicsLand = (factId: string) => act(async () => void (await completeTopicGeneration(factId, ['rowing'])));
/** A feed sync as the scheduler's store reports it. */
const syncStarts = async () => {
    await act(() => new Promise((r) => setTimeout(r, 5)));
    await act(async () => useSchedulerStore.getState().reserveTask('feed-sync'));
};
const syncEnds = (how: 'done' | 'skipped' | 'failed') =>
    act(async () =>
        useSchedulerStore.setState((s) => ({
            taskStartedAt: { ...s.taskStartedAt, 'feed-sync': null },
            taskCurrentStatus: { ...s.taskCurrentStatus, 'feed-sync': how === 'failed' ? 'failed' : 'completed' },
            taskLastRun: how === 'done' ? { ...s.taskLastRun, 'feed-sync': Date.now() } : s.taskLastRun,
        })),
    );
const card = (id: string) => screen.getByTestId(`fact-card-${id}`);
const says = (id: string, words: string) =>
    waitFor(() => expect(within(card(id)).getByText(words)).toBeTruthy(), { timeout: 5000 });
const show = () => render(<ProfileHub header={header} active />);

jest.setTimeout(30_000);
beforeAll(initI18nEn);
beforeEach(() => {
    resetFeedRuns();
    useSchedulerStore.setState({ taskStartedAt: {}, taskLastRun: {}, taskCurrentStatus: {} });
    useNetworkStore.setState({ isConnected: true });
    resetReadHold();
    mockRetry.mockClear();
});
afterEach(async () => {
    await act(async () => useForYouStore.setState({ suggestions: [], syncStatusMessage: null }));
});

it('goes from Finding topics to Fetching news to no stories, and says each step once', async () => {
    const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    const fact = await pending('I row on the Amstel');
    await show();
    await says(fact.id, 'Finding topics');
    await topicsLand(fact.id);
    await says(fact.id, 'Fetching news');
    await syncStarts();
    await says(fact.id, 'Fetching news');
    await syncEnds('done');
    await says(fact.id, EMPTY);
    expect(said.mock.calls.map((c) => c[0])).toEqual(['Finding topics', 'Fetching news', EMPTY]);
});

it('does not count a sync that began before the topics', async () => {
    const fact = await pending('I sail');
    await show();
    await syncStarts();
    await topicsLand(fact.id);
    await syncEnds('done');
    await says(fact.id, 'Fetching news');
    await syncStarts();
    await syncEnds('done');
    await says(fact.id, EMPTY);
});

it.each([
    ['failed', "Couldn't load articles"],
    ['skipped', EMPTY],
] as const)('ends a %s sync in a sentence, not a spinner', async (how, words) => {
    const fact = await pending('I fish');
    await show();
    await topicsLand(fact.id);
    await syncStarts();
    await syncEnds(how);
    await says(fact.id, words);
    expect(screen.queryByTestId(`fact-card-spinner-${fact.id}`)).toBeNull();
});

it('waits for a connection, then goes on by itself', async () => {
    await online(false);
    const fact = await pending('I climb');
    await show();
    await says(fact.id, 'Waiting for connection…');
    await online(true);
    await says(fact.id, 'Finding topics');
    await topicsLand(fact.id);
    await online(false);
    await says(fact.id, 'Waiting for connection…');
});

it('says when topics failed, and Try again asks for them', async () => {
    const fact = await pending('I knit');
    await show();
    await act(() => failTopicGeneration(fact.id, 'no'));
    await says(fact.id, "Couldn't find topics.");
    await act(async () => void fireEvent.press(screen.getByTestId(`fact-card-retry-${fact.id}`)));
    expect(mockRetry).toHaveBeenCalledWith(fact.id, 'I knit');
    mockRetry.mockClear();
    // The card is one screen reader element: Try again is its action too.
    await act(async () => void fireEvent(card(fact.id), 'accessibilityAction', { nativeEvent: { actionName: 'retry' } }));
    expect(mockRetry).toHaveBeenCalledWith(fact.id, 'I knit');
});

it('tells the same truth after a relaunch, and an old fact never goes back to Finding topics', async () => {
    const fact = await pending('I paint');
    await topicsLand(fact.id);
    await act(() => new Promise((r) => setTimeout(r, 5)));
    // Relaunch: only the sync's end time is on the phone.
    useSchedulerStore.getState().loadLastRunTimes({ 'feed-sync': Date.now() });
    const view = await show();
    await says(fact.id, EMPTY);
    await view.unmount();
    // A background run that marks it pending again, its topics still there.
    await act(() => beginTopicGeneration([fact.id]));
    await show();
    await waitFor(() => card(fact.id));
    await act(() => new Promise((r) => setTimeout(r, 400)));
    expect(screen.queryByText('Finding topics')).toBeNull();
});

it('gives two facts their own step, and minus removes one while its topics are being found', async () => {
    const one = await pending('I box');
    const two = await pending('I surf');
    await show();
    await topicsLand(one.id);
    await says(one.id, 'Fetching news');
    await says(two.id, 'Finding topics');
    await act(() => deleteFact(two.id));
    await waitFor(() => expect(screen.queryByTestId(`fact-card-${two.id}`)).toBeNull());
    await says(one.id, 'Fetching news');
});

it('says when Mera reads again while unread stories wait and today’s reading is used up', async () => {
    const fact = await pending('I cycle');
    await topicsLand(fact.id);
    const [topic] = await getByFact(fact.id);
    await act(() => setReadHold({ resetAt: Date.now() + 3 * 3_600_000 }));
    await act(async () =>
        useForYouStore.setState({
            suggestions: [
                {
                    _id: 'w', articleId: 'w', status: 'unscored', relevance: 0, title_en: 'Regatta moves', language_code: 'en',
                    publication_name: 'Paper A', clusters: [], userTopicIds: [], matchedTopics: [{ topicId: topic.id, text: 'rowing' }],
                    firstPubDate: new Date().toISOString(), createdAt: new Date().toISOString(),
                } as never,
            ],
        }),
    );
    await show();
    await waitFor(() => screen.getByText(/^1 unread · Mera reads again at [^.]*(\.m\.)?$/), { timeout: 5000 });
});
