// The "I read" outlets at their seam: the real hook, the server faked at GraphQL. A seen source resolves
// to its publisher through publicationProfile (name plus the card's country), never a text search.
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useOutlets } from '@/components/custom/onboarding/flow/use-outlets';
import { knownSourceNamesForPublisher, resetPublisherSourceNames } from '@/lib/database/services/publisher-source-names';
import { __resetPublicationProfileSession } from '@/lib/publication-profile-service';
import { graphql, initI18nEn, mockGql, mockGqlError, server } from '@/test/helpers';
import { publicationProfile } from '@/test/mock-backend/fixtures/graphql/publications';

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

const source = (name: string) => ({ __typename: 'PublicationSource', _id: `s-${name}`, publication_name: name, category: 'news', publication_type: null, categories: [], feed_language_code: 'en', detected_language_code: 'en' });
const publisher = (id: string, name: string, language = 'en') => ({ __typename: 'NewsPublisher', _id: id, name, website_url: null, country_code: 'NLD', subscription_uri: null, publicationSources: [{ ...source(name), feed_language_code: language, detected_language_code: language }] });
const fill = (...publishers: unknown[]) =>
    mockGql('GetNewsPublishers', {
        newsPublishers: { __typename: 'NewsPublishersResponse', newsPublishers: publishers, pageInfo: { __typename: 'CursorPageInfo', endCursor: null, hasNextPage: false, pageSize: 40 } },
    });
const seen = (name: string, country: string | null, language = 'en') => ({
    kind: 'headline',
    key: `h:${name}`,
    article: { _id: name, publicationSource: { publication_name: name, country_code: country }, original_language_code: language },
});
type News = Parameters<typeof useOutlets>[1];
const newsWith = (...cards: unknown[]) =>
    ({ groups: [{ key: 'world', kind: 'world', status: 'ready', cards, createdAt: 0 }], anyLoading: false, retry: () => undefined, shownHeadlineTitles: () => [] }) as unknown as News;
const ids = (outlets: { id: string }[]) => outlets.map((o) => o.id);

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(() => {
    resetPublisherSourceNames();
    __resetPublicationProfileSession();
});

it('a seen source is looked up by name and its card country, comes first, and its source names are remembered', async () => {
    server.use(
        fill(publisher('p-alpha', 'Alpha Post')),
        mockGql('PublicationProfile', (v) => ({
            publicationProfile: { ...publicationProfile, newsPublisherId: 'p-planet', name: 'Planet Media Group', countryCode: String(v.countryCode), sourceNames: ['The Daily Planet', 'Planet Weekend'] },
        })),
    );
    // Registered after the answers so it sees every request first.
    const sent = record('PublicationProfile', 'SearchPublishers');
    const { result } = await renderHook(() => useOutlets('NL', newsWith(seen('The Daily Planet', 'GBR'), { ...seen('The Daily Planet', 'GBR'), key: 'h:again' })));
    await waitFor(() => expect(ids(result.current.outlets)).toEqual(['p-planet', 'p-alpha']));
    expect(sent.filter((s) => s.op === 'PublicationProfile').map((s) => s.vars)).toEqual([expect.objectContaining({ name: 'The Daily Planet', countryCode: 'GBR' })]);
    expect(sent.some((s) => s.op === 'SearchPublishers')).toBe(false);
    expect(knownSourceNamesForPublisher('p-planet')).toEqual(expect.arrayContaining(['The Daily Planet', 'Planet Weekend']));
});

it('seen outlets in the reader language come first, then the country fill without duplicates', async () => {
    server.use(
        fill(publisher('p-alpha', 'Alpha Post'), publisher('p-daily', 'Daily Tribune'), publisher('p-beta', 'Beta Zeitung', 'de'), publisher('pub-1', 'Der Spiegel')),
        mockGql('PublicationProfile', (v) => ({
            publicationProfile: { ...publicationProfile, newsPublisherId: `p-${String(v.name).split(' ')[0].toLowerCase()}`, name: String(v.name), sourceNames: [String(v.name)] },
        })),
    );
    const sent = record('PublicationProfile');
    // A German headline is not "seen in my language", and a seen publisher in the fill is not looked up.
    const { result } = await renderHook(() => useOutlets('NL', newsWith(seen('Seen Elsewhere', 'NLD'), seen('Daily Tribune', 'NLD', 'en-GB'), seen('Beta Zeitung', 'DEU', 'de'))));
    await waitFor(() => expect(ids(result.current.outlets)).toEqual(['p-seen', 'p-daily', 'p-alpha', 'pub-1']));
    expect(sent.map((s) => s.vars.name)).toEqual(['Seen Elsewhere']);
});

it('a seen source with no country is not looked up', async () => {
    server.use(fill(publisher('p-alpha', 'Alpha Post')), mockGql('PublicationProfile', { publicationProfile: { ...publicationProfile, newsPublisherId: 'p-x' } }));
    // Registered after the answers so it sees every request first.
    const sent = record('PublicationProfile', 'SearchPublishers');
    const { result } = await renderHook(() => useOutlets('NL', newsWith(seen('Nowhere Gazette', null))));
    await waitFor(() => expect(ids(result.current.outlets)).toEqual(['p-alpha']));
    await act(async () => {
        for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setImmediate(resolve));
    });
    expect(sent).toEqual([]);
});

it('a server without publicationProfile is not asked again for later sources', async () => {
    server.use(
        fill(),
        mockGqlError('PublicationProfile', 'GRAPHQL_VALIDATION_FAILED', { message: 'Cannot query field' }),
        mockGqlError('PublicationProfileLegacy', 'GRAPHQL_VALIDATION_FAILED', { message: 'Cannot query field' }),
    );
    // Registered after the answers so it sees every request first.
    const sent = record('PublicationProfile', 'PublicationProfileLegacy');
    const { result, rerender } = await renderHook((news: News) => useOutlets('NL', news), { initialProps: newsWith(seen('First Times', 'NLD')) });
    await waitFor(() => expect(sent.filter((s) => s.op === 'PublicationProfileLegacy')).toHaveLength(1));
    await act(async () => {
        for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setImmediate(resolve));
    });
    const before = sent.length;
    await rerender(newsWith(seen('First Times', 'NLD'), seen('Second Post', 'NLD')));
    await act(async () => {
        for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setImmediate(resolve));
    });
    expect(sent).toHaveLength(before);
    expect(result.current.outlets).toEqual([]);
});
