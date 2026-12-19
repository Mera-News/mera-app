// The "I read" outlets at their seam: the real hook, the server faked at GraphQL. Sources suggests the
// publishers of the reader's country (the country step), never outlets seen on the news shown so far.
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useOutlets } from '@/components/custom/onboarding/flow/use-outlets';
import { graphql, initI18nEn, mockGql, server } from '@/test/helpers';

type Sent = { op: string; vars: Record<string, unknown> };
/** Observes the named operations (the next handler still answers); register it after the answers. */
function record(...ops: string[]) {
    const sent: Sent[] = [];
    server.use(
        graphql.operation(({ operationName, variables }) => {
            if (ops.includes(operationName)) sent.push({ op: operationName, vars: variables });
            return undefined;
        }),
    );
    return sent;
}

const source = (name: string, language: string) => ({ __typename: 'PublicationSource', _id: `s-${name}`, publication_name: name, category: 'news', publication_type: null, categories: [], feed_language_code: language, detected_language_code: language });
const publisher = (id: string, name: string, language = 'en') => ({ __typename: 'NewsPublisher', _id: id, name, website_url: null, country_code: 'NLD', subscription_uri: null, publicationSources: [source(name, language)] });
const fill = (...publishers: unknown[]) =>
    mockGql('GetNewsPublishers', {
        newsPublishers: { __typename: 'NewsPublishersResponse', newsPublishers: publishers, pageInfo: { __typename: 'CursorPageInfo', endCursor: null, hasNextPage: false, pageSize: 40 } },
    });
const ids = (outlets: { id: string }[]) => outlets.map((o) => o.id);

jest.setTimeout(30000);
beforeAll(initI18nEn);

it('suggests the home country publishers in the app language, asks for that country, and never looks a name up', async () => {
    server.use(fill(publisher('p-alpha', 'Alpha Post'), publisher('p-beta', 'Beta Zeitung', 'de'), publisher('p-daily', 'Daily Tribune')));
    const sent = record('GetNewsPublishers', 'PublicationProfile', 'PublicationProfileLegacy', 'SearchPublishers');
    const { result } = await renderHook(() => useOutlets('NL'));
    await waitFor(() => expect(ids(result.current.outlets)).toEqual(['p-alpha', 'p-daily']));
    await act(async () => {
        for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setImmediate(resolve));
    });
    expect(sent.map((s) => s.op)).toEqual(['GetNewsPublishers']);
    expect(sent[0].vars).toEqual(expect.objectContaining({ countryCode: 'NLD' }));
});

it('shows nothing and asks nothing before a country is picked', async () => {
    const sent = record('GetNewsPublishers');
    const { result } = await renderHook(() => useOutlets(''));
    await act(async () => undefined);
    expect(result.current.outlets).toEqual([]);
    expect(result.current.loading).toBe(false);
    expect(sent).toEqual([]);
});
