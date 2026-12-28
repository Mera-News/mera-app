// The stories the empty Follow blank offers (flow/hot-topics.ts): asked once per country from the country's
// headlines and the world's, the model faked at the screen's seam (flow/deps). With no answer the country's
// stories of the year stand in, never a built-in example.
import { useNetworkStore } from '@/lib/stores/network-store';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import type { OnboardingNews } from '@/components/custom/onboarding/flow/deps';
import { FOLLOW_WAIT_MS, resetAppHotTopics, TRENDING_RETRY_MS, TRENDING_WAIT_MS, useAppHotTopics, useHotTopics, useTrendingNow, useTrendingThisYear } from '@/components/custom/onboarding/flow/hot-topics';
import { ArticleService } from '@/lib/article-service';
import { deleteSetting } from '@/lib/database/services/setting-service';
import { initI18nEn } from '@/test/helpers';

type HintsInput = { country: { code: string; name: string }; headlines: string[]; world?: string[] };
const mockHints = jest.fn<Promise<string[] | null>, [HintsInput, unknown]>();
const mockWarm = jest.fn();
let mockComplete = true;
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    // Plain labels stand for stories on the first headline; an object is passed through.
    warmWorldStories: (language: string) => mockWarm(language),
    suggestFollowIdeas: async (input: HintsInput, opts: unknown) => {
        const out = await mockHints(input, opts);
        return out && { rows: out.map((label) => ({ label, search: `${label} (en)` })), complete: mockComplete };
    },
    suggestHotStories: async (input: HintsInput, opts: unknown) => {
        const out = (await mockHints(input, opts)) as (string | { label: string; headline: number })[] | null;
        return out && out.map((s) => (typeof s === 'string' ? { label: s, headline: 1 } : s));
    },
}));

type Groups = OnboardingNews['groups'];
const headline = (title: string, title_en?: string, publisherCount?: number) =>
    ({ kind: 'headline', key: title, article: { _id: title, title, title_en }, publisherCount });
const group = (kind: 'world' | 'country', status: string, titles: ReturnType<typeof headline>[]) => ({ key: kind, kind, status, cards: titles, createdAt: 0 });
const groups = (...g: ReturnType<typeof group>[]) => g as unknown as Groups;

const WORLD = group('world', 'ready', [headline('Ceasefire talks resume'), headline('Markets slide')]);
const COUNTRY = group('country', 'ready', [headline('Kabinet valt', 'Dutch cabinet falls'), headline('NS rail strike')]);

const hook = (code: string | null, initial: Groups) =>
    renderHook(({ c, g }: { c: string | null; g: Groups }) => useHotTopics(c, g), { initialProps: { c: code, g: initial } });
const idea = (label: string) => ({ label, search: `${label} (en)` });
beforeAll(initI18nEn);
const YEAR = [{ name: 'Oorlog in Gaza', searchText: 'Gaza war' }];
const YEAR_ROWS = [{ label: 'Oorlog in Gaza', search: 'Gaza war' }];
let mockYear: jest.SpyInstance;
beforeEach(async () => {
    mockHints.mockReset();
    useNetworkStore.setState({ isConnected: true });
    // Kept on the phone for a day: each test asks anew.
    await deleteSetting('trending_this_year');
    mockYear = jest.spyOn(ArticleService, 'getTrendingThisYear').mockResolvedValue([]);
});

describe('hot stories to follow', () => {
    it('asks once with the country and the world headlines, and offers the answer with the search each row follows', async () => {
        mockHints.mockResolvedValue(['Dutch cabinet crisis', 'NS rail strike']);
        const { result } = await hook('NL', groups(WORLD, COUNTRY));
        await waitFor(() => expect(result.current).toEqual({ rows: [idea('Dutch cabinet crisis'), idea('NS rail strike')], loading: false }));

        expect(mockHints).toHaveBeenCalledTimes(1);
        const input = mockHints.mock.calls[0][0];
        expect(input).toEqual({
            country: { code: 'NL', name: 'Netherlands' },
            // The English title when the card has one.
            headlines: ['Dutch cabinet falls', 'NS rail strike'],
            world: ['Ceasefire talks resume', 'Markets slide'],
        });
    });

    it("has the world's stories named before a country is picked", async () => {
        mockWarm.mockClear();
        await hook(null, groups(WORLD));
        expect(mockWarm.mock.calls).toEqual([['en']]);
    });

    it('is loading while Mera is asked, and a later headline refresh asks nothing more', async () => {
        let answer: (rows: string[]) => void = () => undefined;
        mockHints.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
        const { result, rerender } = await hook('NL', groups(WORLD, COUNTRY));
        await waitFor(() => expect(mockHints).toHaveBeenCalledTimes(1));
        expect(result.current).toEqual({ rows: null, loading: true });
        await waitFor(() => answer(['Dutch cabinet crisis']));
        await waitFor(() => expect(result.current.rows).toEqual([idea('Dutch cabinet crisis')]));

        await rerender({ c: 'NL', g: groups(WORLD, group('country', 'ready', [headline('A newer headline')])) });
        expect(mockHints).toHaveBeenCalledTimes(1);
        expect(result.current.rows).toEqual([idea('Dutch cabinet crisis')]);
    });

    it.each([
        ['no answer', null],
        ['an empty answer', []],
    ])('with %s the country’s stories of the year stand in; with none of those there are no rows', async (_label, reply) => {
        mockHints.mockResolvedValue(reply);
        const none = await hook('NL', groups(WORLD, COUNTRY));
        await waitFor(() => expect(none.result.current).toEqual({ rows: [], loading: false }));
        await none.unmount();

        await deleteSetting('trending_this_year');
        mockYear.mockResolvedValue(YEAR);
        const { result } = await hook('NL', groups(WORLD, COUNTRY));
        // For now, not to keep: the next opening asks Mera again.
        await waitFor(() => expect(result.current).toEqual({ rows: YEAR_ROWS, partial: true, loading: false }));
    });

    it.each([
        ['a country with no headlines', 'NL', groups(WORLD, group('country', 'empty', [])), { code: 'NL', name: 'Netherlands' }],
        ['a country whose headlines fail to load', 'NL', groups(WORLD, group('country', 'error', [])), { code: 'NL', name: 'Netherlands' }],
        ['no country (the reader skipped it)', null, groups(WORLD), { code: '', name: '' }],
    ])('%s: asks with the world’s headlines', async (_label, code, given, country) => {
        mockHints.mockResolvedValue(['Ceasefire talks']);
        const { result } = await hook(code, given);
        await waitFor(() => expect(result.current).toEqual({ rows: [idea('Ceasefire talks')], loading: false }));
        expect(mockHints.mock.calls.map((c) => c[0])).toEqual([{ country, headlines: [], world: ['Ceasefire talks resume', 'Markets slide'] }]);
    });

    it('waits for the country’s headlines before it asks with the world’s alone', async () => {
        const { result } = await hook('NL', groups(WORLD, group('country', 'loading', [])));
        await act(async () => undefined);
        expect(result.current).toEqual({ rows: null, loading: true });
        expect(mockHints).not.toHaveBeenCalled();
    });

    it('with no headlines anywhere nothing is asked, and the stories of the year stand in', async () => {
        mockYear.mockResolvedValue(YEAR);
        const { result } = await hook('NL', groups(group('world', 'empty', []), group('country', 'empty', [])));
        await waitFor(() => expect(result.current.rows).toEqual(YEAR_ROWS));
        expect(mockHints).not.toHaveBeenCalled();
    });

    it('with Mera too slow the stories of the year take over, and her late answer does not swap them', async () => {
        jest.useFakeTimers();
        try {
            mockYear.mockResolvedValue(YEAR);
            let answer: (rows: string[]) => void = () => undefined;
            mockHints.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
            const { result } = await hook('NL', groups(WORLD, COUNTRY));
            await act(() => jest.advanceTimersByTimeAsync(FOLLOW_WAIT_MS - 1));
            expect(result.current).toEqual({ rows: null, loading: true });
            await act(() => jest.advanceTimersByTimeAsync(1));
            expect(result.current.rows).toEqual(YEAR_ROWS);
            await act(async () => answer(['Dutch cabinet crisis']));
            expect(result.current.rows).toEqual(YEAR_ROWS);
        } finally {
            jest.useRealTimers();
        }
    });

    it('a new country with no headlines drops the last country’s stories', async () => {
        mockHints.mockResolvedValue(['Dutch cabinet crisis']);
        const { result, rerender } = await hook('NL', groups(WORLD, COUNTRY));
        await waitFor(() => expect(result.current.rows).toEqual([idea('Dutch cabinet crisis')]));
        mockHints.mockResolvedValue(null);
        await rerender({ c: 'BE', g: groups(WORLD, group('country', 'empty', [])) });
        await waitFor(() => expect(result.current).toEqual({ rows: [], loading: false }));
    });

    it('a new country with headlines asks again, and never shows the last country’s answer meanwhile', async () => {
        mockHints.mockResolvedValueOnce(['Dutch cabinet crisis']).mockResolvedValueOnce(['Belgian strike']);
        const { result, rerender } = await hook('NL', groups(WORLD, COUNTRY));
        await waitFor(() => expect(result.current.rows).toEqual([idea('Dutch cabinet crisis')]));
        await rerender({ c: 'BE', g: groups(WORLD, group('country', 'ready', [headline('Staking in België', 'Belgian strike')])) });
        expect(result.current.rows).not.toEqual([idea('Dutch cabinet crisis')]);
        await waitFor(() => expect(result.current.rows).toEqual([idea('Belgian strike')]));
        expect(mockHints.mock.calls[1][0].country.code).toBe('BE');
    });

    it('headlines that arrive later, after an offline start, are asked about', async () => {
        mockHints.mockResolvedValue(['Dutch cabinet crisis']);
        const { result, rerender } = await hook('NL', groups(group('world', 'offline', []), group('country', 'offline', [])));
        expect(result.current).toEqual({ rows: [], loading: false });
        await rerender({ c: 'NL', g: groups(WORLD, COUNTRY) });
        await waitFor(() => expect(result.current.rows).toEqual([idea('Dutch cabinet crisis')]));
    });
});

describe('the Follow a story sheet', () => {
    beforeEach(() => {
        resetAppHotTopics();
        jest.spyOn(ArticleService, 'getWorldHeadlines').mockResolvedValue({ headlines: [{ article: { _id: 'a', title: 'Dutch cabinet falls' }, publisherCount: 3 }] } as never);
    });
    afterEach(() => {
        mockComplete = true;
        jest.restoreAllMocks();
    });
    const open = async (rows: string[]) => {
        mockHints.mockResolvedValue(rows);
        const view = await renderHook(() => useAppHotTopics('NL'));
        await waitFor(() => expect(view.result.current.rows).not.toBeNull());
        const shown = view.result.current.rows!.map((r) => r.label);
        await view.unmount();
        return shown;
    };

    it('keeps a complete answer for the process, and asks again after one made without the news check', async () => {
        mockComplete = false;
        expect(await open(['Russia Ukraine war'])).toEqual(['Russia Ukraine war']);
        mockComplete = true;
        expect(await open(['Epstein files'])).toEqual(['Epstein files']);
        expect(await open(['Never asked'])).toEqual(['Epstein files']);
        expect(mockHints).toHaveBeenCalledTimes(2);
    });

    it('with no country asks with the world’s headlines, but not while the reader may still pick one', async () => {
        mockHints.mockResolvedValue(['Ceasefire talks']);
        const { result, rerender } = await renderHook(({ picking }: { picking: boolean }) => useAppHotTopics(null, picking), { initialProps: { picking: true } });
        await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
        expect(mockHints).not.toHaveBeenCalled();
        await rerender({ picking: false });
        await waitFor(() => expect(result.current.rows).toEqual([idea('Ceasefire talks')]));
    });

    it('an answer later than the wait is kept for the next opening, and swaps nothing in this one', async () => {
        jest.useFakeTimers();
        try {
            mockYear.mockResolvedValue(YEAR);
            let answer: (rows: string[]) => void = () => undefined;
            mockHints.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
            const view = await renderHook(() => useAppHotTopics('NL'));
            await act(() => jest.advanceTimersByTimeAsync(FOLLOW_WAIT_MS));
            expect(view.result.current.rows).toEqual(YEAR_ROWS);
            await act(async () => answer(['Dutch cabinet crisis']));
            await view.rerender({});
            expect(view.result.current.rows).toEqual(YEAR_ROWS);
            await view.unmount();
            const next = await renderHook(() => useAppHotTopics('NL'));
            expect(next.result.current).toEqual({ rows: [idea('Dutch cabinet crisis')], loading: false });
            expect(mockHints).toHaveBeenCalledTimes(1);
        } finally {
            jest.useRealTimers();
        }
    });
});

describe('Trending now', () => {
    type Page = [title: string, publisherCount: number][];
    const page = (rows: Page) => ({ headlines: rows.map(([title, publisherCount]) => ({ article: { _id: title, title }, publisherCount })) });
    let asks: jest.SpyInstance;
    /** null never answers; an Error fails. */
    const serve = (world: Page | Error | null, country: Page | Error | null = null) => {
        asks = jest.spyOn(ArticleService, 'getWorldHeadlines').mockImplementation((code) => {
            const list = code ? country : world;
            if (list === null) return new Promise(() => undefined);
            return list instanceof Error ? Promise.reject(list) : Promise.resolve(page(list) as never);
        });
    };
    const WORLD_PAGE: Page = [['Ceasefire talks resume', 4], ['Markets slide', 30]];
    const COUNTRY_PAGE: Page = [['Dutch cabinet falls', 3], ['NS rail strike', 12]];
    const onFirst = (label: string) => mockHints.mockImplementation(async () => [label]);

    beforeEach(resetAppHotTopics);
    afterEach(() => {
        jest.useRealTimers();
        asks.mockRestore();
    });

    it('is the stories with a headline, most covered first, the country and the world in turn', async () => {
        serve(WORLD_PAGE, COUNTRY_PAGE);
        mockHints.mockResolvedValue([
            { label: 'Cabinet', headline: 1 },
            { label: 'Ceasefire', headline: 3 },
            { label: 'Utrecht news', headline: 0 },
            { label: 'Rail strike', headline: 2 },
            { label: 'Markets', headline: 4 },
        ] as never);
        const { result } = await renderHook(() => useTrendingNow('NL'));
        await waitFor(() => expect(result.current.rows).toEqual(['Rail strike', 'Markets', 'Cabinet', 'Ceasefire']));
        // Twelve of each list are ranked, not onboarding's five.
        expect(asks.mock.calls.map((c) => c[1].first)).toEqual([12, 12]);
    });

    it.each([
        ['no country', null, null],
        ['a country with no headlines', 'NL', [] as Page],
        ['a country that fails to load', 'NL', new Error('down')],
    ])('shows the world stories for %s', async (_name, code, country) => {
        serve(WORLD_PAGE, country);
        onFirst('Ceasefire');
        const { result } = await renderHook(() => useTrendingNow(code));
        await waitFor(() => expect(result.current.rows).toEqual(['Ceasefire']));
        expect(mockHints.mock.calls[0][0]).toMatchObject({ headlines: [], world: ['Ceasefire talks resume', 'Markets slide'] });
    });

    it('sends both lists when the second arrives after the first, in time', async () => {
        let world: (p: unknown) => void = () => undefined;
        asks = jest.spyOn(ArticleService, 'getWorldHeadlines').mockImplementation((code) =>
            code ? Promise.resolve(page(COUNTRY_PAGE) as never) : new Promise((resolve) => (world = resolve as never)));
        onFirst('Cabinet');
        const { result } = await renderHook(() => useTrendingNow('NL'));
        await act(async () => undefined);
        expect(mockHints).not.toHaveBeenCalled();
        await act(async () => world(page(WORLD_PAGE)));
        await waitFor(() => expect(result.current.rows).toEqual(['Cabinet']));
        expect(mockHints).toHaveBeenCalledTimes(1);
        expect(mockHints.mock.calls[0][0].world).toHaveLength(2);
    });

    it('asks with the list it has once the other is too slow', async () => {
        jest.useFakeTimers();
        serve(null, COUNTRY_PAGE);
        onFirst('Cabinet');
        const { result } = await renderHook(() => useTrendingNow('NL'));
        await act(() => jest.advanceTimersByTimeAsync(TRENDING_WAIT_MS - 1));
        expect(mockHints).not.toHaveBeenCalled();
        await act(() => jest.advanceTimersByTimeAsync(10));
        // The ask's own zero-delay timer is set by the render above.
        await act(() => jest.advanceTimersByTimeAsync(10));
        expect(result.current.rows).toEqual(['Cabinet']);
        expect(mockHints.mock.calls[0][0]).toMatchObject({ headlines: ['Dutch cabinet falls', 'NS rail strike'], world: [] });
    });

    it('is empty and asks nothing when neither list has a headline', async () => {
        serve([], new Error('down'));
        const { result } = await renderHook(() => useTrendingNow('NL'));
        await act(async () => undefined);
        expect(result.current).toEqual({ rows: [], settled: true });
        expect(mockHints).not.toHaveBeenCalled();
    });

    it('is not settled until Mera answers, so nothing is drawn under it too early', async () => {
        serve(WORLD_PAGE, COUNTRY_PAGE);
        let answer: (rows: unknown) => void = () => undefined;
        mockHints.mockImplementation(() => new Promise((resolve) => (answer = resolve as never)));
        const { result } = await renderHook(() => useTrendingNow('NL'));
        await waitFor(() => expect(mockHints).toHaveBeenCalled());
        expect(result.current.settled).toBe(false);
        await act(async () => answer(null));
        await waitFor(() => expect(result.current).toEqual({ rows: [], settled: true }));
    });

    /** One visit to the screen: open it, let it settle, close it. */
    const visit = async (code: string | null = 'NL') => {
        const view = await renderHook(() => useTrendingNow(code));
        for (let i = 0; i < 3; i++) await act(() => jest.advanceTimersByTimeAsync(10));
        const rows = view.result.current.rows;
        await view.unmount();
        return rows;
    };

    it.each([
        ['an empty answer', []],
        ['a failed answer', null],
    ])('asks again after %s only once the pause has passed', async (_name, reply) => {
        jest.useFakeTimers();
        serve(WORLD_PAGE, COUNTRY_PAGE);
        mockHints.mockResolvedValue(reply);
        await visit();
        await visit();
        expect(mockHints).toHaveBeenCalledTimes(1);
        await act(() => jest.advanceTimersByTimeAsync(TRENDING_RETRY_MS));
        onFirst('Cabinet');
        expect(await visit()).toEqual(['Cabinet']);
        expect(mockHints).toHaveBeenCalledTimes(2);
    });

    it('uses a list that came in late the next time the screen opens, once', async () => {
        jest.useFakeTimers();
        serve(null, COUNTRY_PAGE);
        onFirst('Cabinet');
        const first = await renderHook(() => useTrendingNow('NL'));
        for (let i = 0; i < 3; i++) await act(() => jest.advanceTimersByTimeAsync(TRENDING_WAIT_MS));
        expect(first.result.current.rows).toEqual(['Cabinet']);
        await first.unmount();

        asks.mockRestore();
        serve(WORLD_PAGE, COUNTRY_PAGE);
        onFirst('Ceasefire');
        expect(await visit()).toEqual(['Ceasefire']);
        expect(mockHints.mock.calls[1][0].world).toHaveLength(2);
        expect(await visit()).toEqual(['Ceasefire']);
        expect(mockHints).toHaveBeenCalledTimes(2);
    });

    it('keeps the rows from one list, and asks nothing more, while the other stays empty', async () => {
        jest.useFakeTimers();
        serve(WORLD_PAGE, []);
        onFirst('Ceasefire');
        expect(await visit()).toEqual(['Ceasefire']);
        expect(await visit()).toEqual(['Ceasefire']);
        expect(mockHints).toHaveBeenCalledTimes(1);
    });
});

describe('useTrendingThisYear (the year list, from the phone or once a day from the server)', () => {
    const STORY = { name: 'Oorlog in Gaza', searchText: 'Gaza war' };
    let ask: jest.SpyInstance;
    beforeEach(() => {
        useNetworkStore.setState({ isConnected: true });
        ask = jest.spyOn(ArticleService, 'getTrendingThisYear').mockResolvedValue([STORY]);
    });
    afterEach(() => ask.mockRestore());

    it('asks nothing and is empty with no country or offline', async () => {
        const none = await renderHook(() => useTrendingThisYear(null));
        useNetworkStore.setState({ isConnected: false });
        const offline = await renderHook(() => useTrendingThisYear('NL'));
        await act(async () => undefined);
        expect([none.result.current, offline.result.current, ask.mock.calls.length]).toEqual([[], [], 0]);
    });

    it("is the country's list", async () => {
        const { result } = await renderHook(() => useTrendingThisYear('NL'));
        await waitFor(() => expect(result.current).toEqual([STORY]));
    });
});
