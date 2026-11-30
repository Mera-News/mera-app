// useOnboardingNews: the real hook over the real fact, location and story services on the in-memory
// database, the real for-you store and MSW's headline editions. Faked: the scheduler trigger (no feed
// sync runs) and, for the timeout case, the clock.
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { __resetWorldTopicsSupport } from '@/lib/article-service';
import { addFact } from '@/lib/database/services/fact-service';
import { followOnboardingStory, saveOnboardingCountry } from '@/lib/onboarding-data/answers';
import { __resetOnboardingBackgroundForTests } from '@/lib/onboarding-data/background';
import { WHY_TIMEOUT_MS } from '@/lib/onboarding-data/news-groups';
import { useOnboardingNews } from '@/lib/onboarding-data/use-onboarding-news';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useForYouStore, type ForYouSuggestion } from '@/lib/stores/for-you-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { quietLogger, resetPersonaMemory, settleWrites } from '@/test/integration/data/services/persona/support';

let n = 0;
function row(over: Partial<ForYouSuggestion>): ForYouSuggestion {
    const id = `onb-s${++n}`;
    const pub = new Date(Date.now() - 3_600_000).toISOString();
    return {
        _id: id,
        articleId: id,
        clusters: [],
        relevance: 0,
        reason: '',
        status: 'reason_pending',
        country_code: null,
        language_code: 'en',
        publication_name: 'Daily',
        title_en: id,
        title_original: null,
        description_en: null,
        article_url: null,
        image_url: null,
        userTopicIds: [],
        createdAt: pub,
        firstPubDate: pub,
        rawScore: null,
        eventType: null,
        headlineScope: null,
        matchedTopics: [],
        factIds: [],
        ...over,
    } as ForYouSuggestion;
}

const setRows = (rows: ForYouSuggestion[]) => act(async () => useForYouStore.setState({ suggestions: rows }));

beforeEach(() => {
    quietLogger();
    resetPersonaMemory();
    __resetOnboardingBackgroundForTests();
    __resetWorldTopicsSupport();
    useNetworkStore.setState({ isConnected: true });
    useAppLanguageStore.setState({ appLanguage: 'en' });
    jest.spyOn(AppScheduler, 'trigger').mockResolvedValue('started' as never);
});
afterEach(async () => {
    await settleWrites();
    jest.restoreAllMocks();
});

it('shows World before any answer, then the country on top once it is saved', async () => {
    const { result } = await renderHook(() => useOnboardingNews());
    await waitFor(() => expect(result.current.groups.map((g) => [g.key, g.status])).toEqual([['world', 'ready']]));
    expect(result.current.shownHeadlineTitles('world')).toHaveLength(5);
    expect(result.current.shownHeadlineTitles('country')).toEqual([]);

    await act(async () => saveOnboardingCountry('NL'));
    await waitFor(() => expect(result.current.groups.map((g) => [g.key, g.status])).toEqual([['country', 'ready'], ['world', 'ready']]));
    expect(result.current.groups[0].subject).toBe('NL');
    expect(result.current.anyLoading).toBe(false);
});

it("a fact card writing its note stops shimmering 20 s after it was first shown", async () => {
    const fact = await addFact('Commutes to Zuidas by bike');
    const pending = row({ factIds: [fact.id], relevance: 0.7 });
    await setRows([pending]);
    const { result } = await renderHook(() => useOnboardingNews());
    const card = () => result.current.groups.find((g) => g.key === `fact:${fact.id}`)?.cards[0];
    await waitFor(() => expect(card()).toMatchObject({ kind: 'fact', why: 'writing' }));
    expect(result.current.anyLoading).toBe(true);

    const later = Date.now() + WHY_TIMEOUT_MS + 1_000;
    jest.spyOn(Date, 'now').mockReturnValue(later);
    await waitFor(() => expect(card()).toMatchObject({ why: 'timedOut' }), { timeout: 3_000 });

    await setRows([{ ...pending, status: 'complete', reason: 'You ride through Zuidas daily.' }]);
    await waitFor(() => expect(card()).toMatchObject({ why: 'done' }));
});

it('a card Mera discards after it was shown stays, leaving, until the next answer adds a group', async () => {
    const first = await addFact('Works as a nurse');
    const pending = row({ factIds: [first.id], relevance: 0.7 });
    await setRows([pending]);
    const { result } = await renderHook(() => useOnboardingNews());
    const firstGroup = () => result.current.groups.find((g) => g.key === `fact:${first.id}`);
    await waitFor(() => expect(firstGroup()?.cards).toHaveLength(1));

    await setRows([{ ...pending, status: 'complete', relevance: 0.1 }]);
    await waitFor(() => expect(firstGroup()?.cards[0]).toMatchObject({ leaving: true, why: 'done' }));
    expect(firstGroup()?.status).toBe('empty');

    const second = await addFact('Plays chess');
    await waitFor(() => expect(result.current.groups[0].key).toBe(`fact:${second.id}`));
    await waitFor(() => expect(firstGroup()?.cards).toEqual([]));
});

it('a follow with no news keeps looking until a sync that started after it has finished', async () => {
    useSchedulerStore.setState({ taskStartedAt: {}, taskLastRun: {} });
    const { result } = await renderHook(() => useOnboardingNews());
    await act(async () => {
        await followOnboardingStory({ label: 'Dutch election', searchText: 'Dutch election' });
    });
    const follow = () => result.current.groups.find((g) => g.kind === 'follow');
    await waitFor(() => expect(follow()?.status).toBe('loading'));

    // A sync that started BEFORE the follow finishes: still looking.
    await act(async () => useSchedulerStore.setState({ taskStartedAt: { 'feed-sync': 1 } }));
    await act(async () => useSchedulerStore.setState({ taskStartedAt: { 'feed-sync': null }, taskLastRun: { 'feed-sync': Date.now() } }));
    expect(follow()?.status).toBe('loading');

    // The follow's own sync finishes with nothing: nothing yet.
    await act(async () => useSchedulerStore.setState({ taskStartedAt: { 'feed-sync': Date.now() + 1 } }));
    await act(async () => useSchedulerStore.setState({ taskStartedAt: { 'feed-sync': null }, taskLastRun: { 'feed-sync': Date.now() + 2 } }));
    await waitFor(() => expect(follow()?.status).toBe('empty'));
});
