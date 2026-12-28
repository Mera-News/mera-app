import { listItems, storiesPerTopic } from '@/components/custom/facts/fact-page-model';
import { withLiveMutes } from '@/components/custom/feed/use-session-geo-context';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';

function row(id: string, over: Partial<ForYouSuggestion>): ForYouSuggestion {
    return { _id: id, matchedTopics: [], ...over } as unknown as ForYouSuggestion;
}

describe('fact page model', () => {
    it('lists a story once per matched topic, by id or by text', () => {
        const of = storiesPerTopic([
            { data: row('1', { matchedTopics: [{ topicId: 't1', text: 'Power outages' }] }), members: [] },
            {
                data: row('2', { matchedTopics: [{ topicId: 't1', text: 'Power outages' }] }),
                members: [row('3', { matchedTopics: [{ topicId: null, text: 'Housing' }] })],
            },
        ]);
        const ids = (topic: { id: string; text: string }) => of(topic).map((s) => s.data._id);
        expect(ids({ id: 't1', text: 'Power outages' })).toEqual(['1', '2']);
        expect(ids({ id: 't9', text: ' housing ' })).toEqual(['2']);
        expect(ids({ id: 't8', text: 'Nothing' })).toEqual([]);
    });
});

describe('listItems', () => {
    const item = (kind: 'group' | 'discarded', id: string, ms: number, relevance = 0.7) =>
        ({ kind, key: id, unread: id.startsWith('u'), group: { data: { _id: id, relevance }, members: [], pubDateMs: ms } }) as never;
    const items = [
        item('group', 'low', 90, 0.45),
        item('group', 'high-old', 10, 0.85),
        item('group', 'med-b', 30),
        item('group', 'u-new', 99, 0),
        item('group', 'med-a', 30),
        item('discarded', 'd-old', 5, 0.9),
        item('discarded', 'd-new', 20, 0.1),
    ];
    const keys = (discardedOnly: boolean, sort: 'priority' | 'newest') => listItems(discardedOnly, sort, items).map((x) => x.key);

    it('by priority: the band, then newest, then id, and the unread last', () => {
        expect(keys(false, 'priority')).toEqual(['high-old', 'med-a', 'med-b', 'low', 'u-new']);
    });

    it('newest first puts the unread by its date', () => {
        expect(keys(false, 'newest')).toEqual(['u-new', 'low', 'med-a', 'med-b', 'high-old']);
    });

    it('the discarded ones alone, newest first whatever the sort', () => {
        expect(keys(true, 'priority')).toEqual(['d-new', 'd-old']);
    });
});

describe('withLiveMutes', () => {
    const base = { homeCountryAlpha3: null, otherCountriesAlpha3: [], appLanguageBase: 'en' };
    const held = { ...base, preferredPublications: new Set(['old']), publicationMultipliers: new Map([['old', 0]]) };

    it('takes the live hides and keeps everything else held', () => {
        const live = {
            ...base,
            preferredPublications: new Set(['new']),
            publicationMultipliers: new Map([['new', 0], ['old', 0], ['starred', 1.5]]),
        };
        const out = withLiveMutes(held, live);
        expect(out?.publicationMultipliers).toEqual(new Map([['new', 0], ['old', 0]]));
        expect(out?.preferredPublications).toBe(held.preferredPublications);
    });

    it('returns the held object while the hides agree, so a star moves nothing', () => {
        const live = { ...base, publicationMultipliers: new Map([['old', 0], ['starred', 1.5]]) };
        expect(withLiveMutes(held, live)).toBe(held);
    });

    it('an Undo that clears the last tag clears the hide', () => {
        expect(withLiveMutes(held, base)?.publicationMultipliers).toEqual(new Map());
    });

    it('a hide lifted onto a star takes the live value', () => {
        const live = { ...base, publicationMultipliers: new Map([['old', 1.5]]) };
        expect(withLiveMutes(held, live)?.publicationMultipliers).toEqual(new Map([['old', 1.5]]));
    });

    it('keeps the held context while the live one is missing', () => {
        expect(withLiveMutes(held, null)).toBe(held);
        expect(withLiveMutes(null, base)).toBeNull();
    });
});
