// Explore's pages: World and countries, then one page per publication tab, under the stored order.
import { deriveExplorePages, mutedPublications } from '@/components/custom/explore/use-explore-pages';
import { suggestedCountries, suggestedPublications } from '@/components/custom/explore/explore-suggestions';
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

it('suggests hidden place countries, then the publication tabs countries, none that already has a page', () => {
    expect(suggestedCountries(['NLD', 'DEU'], ['FRA', 'DEU', null], new Set(['NL']))).toEqual(['DE', 'FR']);
});

it('never suggests a muted publication, matched by publisher id or by name', () => {
    const muted = mutedPublications([
        tagged({ publisherId: 'a', kind: 'mute', names: ['Alpha'] }),
        tagged({ kind: 'mute', names: ['Beta Daily'] }),
        tagged({ publisherId: 'c', kind: 'boost', names: ['Gamma'] }),
    ]);
    const pub = (id: string, name: string) => ({ _id: id, name, country_code: 'NLD' }) as never;
    const out = suggestedPublications([pub('a', 'Alpha'), pub('b', 'Beta Daily'), pub('c', 'Gamma')], null, new Set(), muted);
    expect(out.map((o) => o.id)).toEqual(['c']);
});
