// The "I read" outlets at their seam: the real hook, the server faked at GraphQL. Sources suggests the
// publishers of the reader's country (the country step), never outlets seen on the news shown so far.
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useOutlets } from '@/components/custom/onboarding/flow/use-outlets';
import { setSourcePrefFromUi } from '@/lib/database/services/publication-pref-ui-actions';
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

const source = (name: string, language: string, type: string | null = null) => ({ __typename: 'PublicationSource', _id: `s-${name}`, publication_name: name, category: 'news', publication_type: type, categories: [], feed_language_code: language, detected_language_code: language });
const publisher = (id: string, name: string, language = 'en', type: string | null = null) => ({ __typename: 'NewsPublisher', _id: id, name, website_url: null, country_code: 'NLD', subscription_uri: null, publicationSources: [source(name, language, type)] });
const fill = (...publishers: unknown[]) =>
    mockGql('GetNewsPublishers', {
        newsPublishers: { __typename: 'NewsPublishersResponse', newsPublishers: publishers, pageInfo: { __typename: 'CursorPageInfo', endCursor: null, hasNextPage: false, pageSize: 40 } },
    });
const ids = (outlets: { id: string }[]) => outlets.map((o) => o.id);

jest.setTimeout(30000);
beforeAll(initI18nEn);

it('suggests the home country publishers, the app language first, and never looks a name up', async () => {
    server.use(fill(publisher('p-alpha', 'Alpha Post'), publisher('p-beta', 'Beta Zeitung', 'de'), publisher('p-daily', 'Daily Tribune')));
    const sent = record('GetNewsPublishers', 'PublicationProfile', 'PublicationProfileLegacy', 'SearchPublishers');
    const { result } = await renderHook(() => useOutlets('NL'));
    await waitFor(() => expect(ids(result.current.outlets)).toEqual(['p-alpha', 'p-daily', 'p-beta']));
    expect(ids(result.current.all)).toEqual(['p-alpha', 'p-beta', 'p-daily']);
    await act(async () => {
        for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setImmediate(resolve));
    });
    expect(sent.map((s) => s.op)).toEqual(['GetNewsPublishers']);
    expect(sent[0].vars).toEqual(expect.objectContaining({ countryCode: 'NLD', first: 300 }));
});

it('offers up to 8 news publications then up to 4 government ones, a starred one first', async () => {
    const news = Array.from({ length: 10 }, (_, i) => publisher(`n${i}`, `News ${i}`, 'nl', 'newspaper'));
    const gov = Array.from({ length: 6 }, (_, i) => publisher(`g${i}`, `Gov ${i}`, 'nl', i ? 'government' : 'regulator'));
    server.use(fill(...gov, ...news, publisher('n-en', 'Zed English', 'en')));
    await setSourcePrefFromUi({ kind: 'publisher', names: ['News 9'] }, 'prioritised');
    const { result } = await renderHook(() => useOutlets('NL'));
    await waitFor(() =>
        expect(ids(result.current.outlets)).toEqual(['n9', 'n-en', 'n0', 'n1', 'n2', 'n3', 'n4', 'n5', 'g0', 'g1', 'g2', 'g3']),
    );
});

it('shows nothing and asks nothing before a country is picked', async () => {
    const sent = record('GetNewsPublishers');
    const { result } = await renderHook(() => useOutlets(''));
    await act(async () => undefined);
    expect(result.current.outlets).toEqual([]);
    expect(result.current.loading).toBe(false);
    expect(sent).toEqual([]);
});
