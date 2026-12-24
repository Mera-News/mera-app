// useOnboardingNews: the real hook over the real fact, location and story services on the in-memory
// database, the real for-you store and MSW's headline editions. Faked: the scheduler trigger (no feed
// sync runs).
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { __resetWorldTopicsSupport } from '@/lib/article-service';
import { addFact } from '@/lib/database/services/fact-service';
import { stampChecked } from '@/lib/database/services/tracked-story-service';
import { followOnboardingStory, saveOnboardingCountry } from '@/lib/onboarding-data/answers';
import { __resetOnboardingBackgroundForTests } from '@/lib/onboarding-data/background';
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
    expect(result.current.shownHeadlineTitles('world').length).toBeGreaterThan(5);
    expect(result.current.shownHeadlineTitles('country')).toEqual([]);

    await act(async () => saveOnboardingCountry('NL'));
    await waitFor(() => expect(result.current.groups.map((g) => [g.key, g.status])).toEqual([['country', 'ready'], ['world', 'ready']]));
    expect(result.current.groups[0].subject).toBe('NL');
    expect(result.current.anyLoading).toBe(false);
});

it("a fact's group holds its rows as they land, read or not", async () => {
    const fact = await addFact('Commutes to Zuidas by bike');
    const { result } = await renderHook(() => useOnboardingNews());
    const factGroup = () => result.current.groups.find((g) => g.key === `fact:${fact.id}`);
    await waitFor(() => expect(factGroup()?.factId).toBe(fact.id));
    expect(factGroup()?.cards).toHaveLength(0);

    const pending = row({ factIds: [fact.id], relevance: 0.7 });
    await setRows([pending]);
    await waitFor(() => expect(factGroup()?.cards).toEqual([{ kind: 'row', key: `row:${pending._id}`, suggestion: pending }]));
    expect(factGroup()?.status).toBe('ready');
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

    // The follow's own sync finishes, but its reconcile (fire and forget) has not grown the story yet.
    const started = Date.now();
    await act(async () => useSchedulerStore.setState({ taskStartedAt: { 'feed-sync': started } }));
    await act(async () => useSchedulerStore.setState({ taskStartedAt: { 'feed-sync': null }, taskLastRun: { 'feed-sync': started + 2 } }));
    expect(follow()?.status).toBe('loading');

    // The reconcile checked the story and found nothing: nothing yet.
    await act(async () => {
        while (Date.now() <= started) await new Promise((r) => setTimeout(r, 2));
        await stampChecked(follow()!.storyId!);
    });
    await waitFor(() => expect(follow()?.status).toBe('empty'));
});
