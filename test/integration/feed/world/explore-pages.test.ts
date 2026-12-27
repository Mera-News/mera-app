// Explore's pages: World and countries, then one page per publication tab, under the stored order.
import { deriveExplorePages, favouritePublications, mutedPublications } from '@/components/custom/explore/use-explore-pages';
import type { TaggedPublication } from '@/components/custom/publication-preferences/use-adjusted-sources';
import type { WorldPage } from '@/lib/explore/world-pages';

const world = (id: string): WorldPage => ({ id, scope: { id, kind: id === 'world' ? 'world' : 'country', label: id } as never, origin: 'browse' }) as WorldPage;
const tagged = (over: Partial<TaggedPublication>): TaggedPublication => ({
    key: over.publisherId ?? 'k',
    displayName: 'X',
    publisherId: null,
    countryCode: null,
    kind: null,
    subscribed: false,
    names: [],
    ...over,
});

it('publication pages join after the countries, and the stored order places them', () => {
    const pubs = [{ publisherId: 'a', rawName: 'A' }];
    const pages = [world('world'), world('country:NL')];
    expect(deriveExplorePages(pages, pubs, null).map((p) => p.id)).toEqual(['world', 'country:NL', 'pub:a']);
    expect(deriveExplorePages(pages, pubs, ['pub:a', 'world', 'country:NL']).map((p) => p.id)).toEqual(['pub:a', 'world', 'country:NL']);
    // No stored place: after the last tab of its kind.
    const more = [...pubs, { publisherId: 'b', rawName: 'B' }];
    expect(deriveExplorePages([...pages, world('country:DE')], more, ['country:NL', 'pub:a', 'world']).map((p) => p.id)).toEqual(['country:NL', 'country:DE', 'pub:a', 'pub:b', 'world']);
    // A removed tab's stored id is dropped.
    expect(deriveExplorePages(pages, [], ['pub:a', 'world']).map((p) => p.id)).toEqual(['world', 'country:NL']);
});

it('the muted publications, by publisher id and by name', () => {
    const muted = mutedPublications([
        tagged({ publisherId: 'a', kind: 'mute', names: ['Alpha'] }),
        tagged({ kind: 'mute', names: ['Beta Daily'] }),
        tagged({ publisherId: 'c', kind: 'boost', names: ['Gamma'] }),
    ]);
    expect([...muted].sort()).toEqual(['a', 'alpha', 'beta daily']);
});

// Favourites first (owner): read order only, the reader's own order inside each group.
it('tabs of Preferred and Subscribed publications stand before the other publication tabs', () => {
    const pubs = ['a', 'b', 'c', 'd'].map((id) => ({ publisherId: id, rawName: id.toUpperCase() }));
    const favourites = favouritePublications([
        tagged({ publisherId: 'c', kind: 'boost', names: ['C'] }),
        // A star whose publisher the phone did not know: matched by name.
        tagged({ kind: 'boost', names: ['D'] }),
        tagged({ publisherId: 'a', kind: 'mute', names: ['A'] }),
    ]);
    const pages = [world('world'), world('country:NL')];
    expect(deriveExplorePages(pages, pubs, ['world', 'pub:a', 'country:NL', 'pub:b', 'pub:d', 'pub:c'], [], favourites).map((p) => p.id)).toEqual([
        'world', 'pub:d', 'country:NL', 'pub:c', 'pub:a', 'pub:b',
    ]);
    expect([...favouritePublications([tagged({ publisherId: 'b', subscribed: true })])]).toEqual(['b']);
});
