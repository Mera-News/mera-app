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
    const item = (kind: 'group' | 'discarded', id: string, ms: number) =>
        ({ kind, key: id, unread: id.startsWith('u'), group: { data: { _id: id }, members: [], pubDateMs: ms } }) as never;
    const items = [
        item('group', 'p-old', 10),
        item('group', 'p-new', 30),
        item('group', 'u', 25),
        item('discarded', 'd-mid', 20),
    ];
    const keys = (filter: 'suggested' | 'unread' | 'discarded') => listItems(filter, items).map((x) => x.key);

    it('Suggested, not read and Discarded split the stories between them, newest published first', () => {
        expect(keys('suggested')).toEqual(['p-new', 'p-old']);
        expect(keys('unread')).toEqual(['u']);
        expect(keys('discarded')).toEqual(['d-mid']);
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
