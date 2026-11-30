// useHeadlineGroup (the onboarding World and country groups): the real hook with the real
// ArticleService, Apollo client and MSW. Faked: nothing but the network edge. The network store is
// real and driven directly; the language document's fallbacks are module state, reset per test.
import { act, renderHook, waitFor } from '@testing-library/react-native';

import ArticleService, { __resetWorldTopicsSupport } from '@/lib/article-service';
import { useHeadlineGroup } from '@/lib/onboarding-data/news-fetch';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { graphql, mockGql, mockGqlError, server } from '@/test/helpers';
import { articlesForCountry } from '@/test/mock-backend/fixtures/articles';
import { quietLogger } from '@/test/integration/data/services/persona/support';

const leaders = (code: string | null) => {
    const list = articlesForCountry(code);
    return list.filter((a, i) => list.findIndex((x) => x.clusterIndex === a.clusterIndex) === i);
};

/** Every worldHeadlines request the mock receives, with its variables. */
function record() {
    const sent: Record<string, any>[] = [];
    server.use(
        graphql.operation(({ operationName, variables }) => {
            if (/^GetWorldHeadlines/.test(operationName ?? '')) sent.push(variables);
            return undefined; // observe only; the default handler answers
        }),
    );
    return sent;
}

beforeEach(() => {
    quietLogger();
    __resetWorldTopicsSupport();
    useNetworkStore.setState({ isConnected: true });
    useAppLanguageStore.setState({ appLanguage: 'en' });
});

afterEach(() => jest.restoreAllMocks());

it('loads five World stories in the app language, with no country', async () => {
    useAppLanguageStore.setState({ appLanguage: 'hi' });
    const sent = record();
    const getStories = jest.spyOn(ArticleService, 'getArticlesForStories');
    const { result } = await renderHook(() => useHeadlineGroup(null));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.articles.map((a) => a._id)).toEqual(leaders(null).slice(0, 5).map((a) => a.id));
    expect(sent[0]).toMatchObject({ countryCode: null, first: 5, language: 'hi' });
    expect(getStories).not.toHaveBeenCalled();
    getStories.mockRestore();
});

it('asks the server for the saved alpha-2 country by its alpha-3 code', async () => {
    const sent = record();
    const { result } = await renderHook(() => useHeadlineGroup('NL'));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(sent[0]).toMatchObject({ countryCode: 'NLD', first: 5 });
    expect(result.current.articles.map((a) => a._id)).toEqual(leaders('NLD').slice(0, 5).map((a) => a.id));
});

it('an empty edition is empty, not an error', async () => {
    server.use(
        mockGql(/^GetWorldHeadlines/, {
            worldHeadlines: {
                __typename: 'WorldHeadlinesResponse',
                headlines: [],
                pageInfo: { __typename: 'CursorPageInfo', hasNextPage: false, endCursor: null },
                editionBuiltAt: null,
                facets: [],
            },
        }),
    );
    const { result } = await renderHook(() => useHeadlineGroup(null));
    await waitFor(() => expect(result.current.status).toBe('empty'));
    expect(result.current.articles).toEqual([]);
});

it('a failed request is an error, and retry() fetches again', async () => {
    server.use(mockGqlError(/^GetWorldHeadlines/, 'BAD_USER_INPUT'));
    const { result } = await renderHook(() => useHeadlineGroup(null));
    await waitFor(() => expect(result.current.status).toBe('error'));

    server.resetHandlers();
    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.articles).toHaveLength(5);
});

it('offline sends nothing, then loads by itself when the connection returns', async () => {
    useNetworkStore.setState({ isConnected: false });
    const sent = record();
    const { result } = await renderHook(() => useHeadlineGroup(null));
    expect(result.current.status).toBe('offline');
    expect(sent).toHaveLength(0);

    await act(async () => useNetworkStore.setState({ isConnected: true }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(sent).toHaveLength(1);
});

it('a page that loaded is not fetched again when the connection blips', async () => {
    const sent = record();
    const { result } = await renderHook(() => useHeadlineGroup(null));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => useNetworkStore.setState({ isConnected: false }));
    await act(async () => useNetworkStore.setState({ isConnected: true }));
    expect(result.current.status).toBe('ready');
    expect(sent).toHaveLength(1);
});
