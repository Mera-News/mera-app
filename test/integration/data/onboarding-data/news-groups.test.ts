// The onboarding news group builder: ordering, the cap of 5, follow/fact/sources rules.
import type { NewsArticle } from '@/lib/generated/graphql-types';
import { buildOnboardingNewsGroups, type NewsGroupInput } from '@/lib/onboarding-data/news-groups';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';

const NOW = Date.parse('2026-11-30T12:00:00Z');
const HOUR = 3_600_000;

const article = (id: string) => ({ _id: id }) as unknown as NewsArticle;
let n = 0;
function row(over: Partial<ForYouSuggestion> & { ageH?: number } = {}): ForYouSuggestion {
    const { ageH = 1, ...rest } = over;
    const id = `s${++n}`;
    const pub = new Date(NOW - ageH * HOUR).toISOString();
    return {
        _id: id,
        articleId: `a-${id}`,
        clusters: [],
        relevance: 0.7,
        reason: 'because',
        status: 'complete',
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
        ...rest,
    } as ForYouSuggestion;
}

const base = (over: Partial<NewsGroupInput> = {}): NewsGroupInput => ({
    world: { status: 'ready', articles: [1, 2, 3, 4, 5, 6, 7].map((i) => article(`w${i}`)) },
    country: null,
    suggestions: [],
    facts: [],
    stories: [],
    preferredSources: [],
    syncedFrom: null,
    now: NOW,
    shown: {},
    ...over,
});

describe('onboarding news groups', () => {
    it('orders newest answer first, world last, and caps each group at 5', () => {
        const groups = buildOnboardingNewsGroups(
            base({
                country: { status: 'ready', articles: [1, 2, 3, 4, 5, 6].map((i) => article(`c${i}`)), createdAt: 100 },
                stories: [{ id: 'st', label: 'Story', topicId: 't1', memberIds: [], createdAt: 200 }],
                facts: [{ id: 'f', statement: 'Fact', createdAt: 300, topicsReadyAt: 300 }],
            }),
        );
        expect(groups.map((g) => g.key)).toEqual(['fact:f', 'follow:st', 'country', 'world']);
        expect(groups[2].cards).toHaveLength(5);
        expect(groups[3].cards).toHaveLength(5);
        expect(groups[3].createdAt).toBe(0);
    });

    it('follow: matches the topic id, newest first, max 5; falls back to member ids; empty otherwise', () => {
        const hits = [1, 2, 3, 4, 5, 6].map((i) => row({ ageH: i, matchedTopics: [{ topicId: 't1', text: 'x' }] }));
        const other = row({ matchedTopics: [{ topicId: 't2', text: 'y' }] });
        const legacy = row({ ageH: 2 });
        const groups = buildOnboardingNewsGroups(
            base({
                suggestions: [...hits, other, legacy],
                stories: [
                    { id: 'a', label: 'A', topicId: 't1', memberIds: [], createdAt: 2 },
                    { id: 'b', label: 'B', topicId: null, memberIds: [legacy.articleId], createdAt: 3 },
                    { id: 'c', label: 'C', topicId: 't9', memberIds: [], createdAt: 4 },
                ],
            }),
        );
        const byKey = Object.fromEntries(groups.map((g) => [g.key, g]));
        expect(byKey['follow:a'].cards.map((c) => (c.kind === 'row' ? c.suggestion._id : ''))).toEqual(
            hits.slice(0, 5).map((h) => h._id),
        );
        expect(byKey['follow:b'].cards).toHaveLength(1);
        expect(byKey['follow:a'].storyId).toBe('a');
        expect(byKey['follow:c'].status).toBe('empty');
        const story = { id: 'd', label: 'D', topicId: 't9', memberIds: [], createdAt: NOW - 5_000 };
        const status = (syncedFrom: number | null) =>
            buildOnboardingNewsGroups(base({ stories: [story], syncedFrom }))[0].status;
        expect(status(null)).toBe('loading');
        expect(status(NOW - 6_000)).toBe('loading'); // started before the follow
        expect(status(NOW - 4_000)).toBe('empty'); // a sync after the follow found nothing
    });

    describe('fact', () => {
        const fact = { id: 'f', statement: 'I like jazz', createdAt: 10, topicsReadyAt: 10 };
        const run = (rows: ForYouSuggestion[], shown = {}, now = NOW) =>
            buildOnboardingNewsGroups(base({ facts: [fact], suggestions: rows, now, shown: { 'fact:f': shown } })).find(
                (g) => g.key === 'fact:f',
            )!;
        const why = (g: ReturnType<typeof run>) => g.cards.map((c) => (c.kind === 'fact' ? [c.suggestion._id, c.why, !!c.leaving] : null));

        it('shows only scored rows at Medium or above: unscored and Low ones stay out', () => {
            const unscored = row({ factIds: ['f'], status: 'unscored', relevance: 0, reason: '', ageH: 1 });
            const pending = row({ factIds: ['f'], status: 'reason_pending', reason: '', ageH: 2 });
            const lo = row({ factIds: ['f'], relevance: 0.5, ageH: 3 });
            const hi = row({ factIds: ['f'], relevance: 0.9, ageH: 4 });
            const g = run([unscored, pending, lo, hi]);
            expect(why(g)).toEqual([
                [hi._id, 'done', false],
                [pending._id, 'writing', false],
            ]);
            expect(g.status).toBe('ready');
        });

        it('keeps first-shown order: a higher score arriving later queues behind, and a shown card stays when its score drops', () => {
            const a = row({ factIds: ['f'], relevance: 0.7 });
            const b = row({ factIds: ['f'], relevance: 0.65 });
            const later = row({ factIds: ['f'], relevance: 0.95 });
            const shown = { [`fact:${b._id}`]: NOW - 3000, [`fact:${a._id}`]: NOW - 2000 };
            expect(why(run([a, b, later], shown)).map((c) => c![0])).toEqual([b._id, a._id, later._id]);
            const dropped = { ...a, relevance: 0.3 };
            expect(why(run([dropped, b, later], shown)).map((c) => c![0])).toEqual([b._id, a._id, later._id]);
        });

        it('shows at most 5, the ones already shown first', () => {
            const rows = [1, 2, 3, 4, 5, 6].map((i) => row({ factIds: ['f'], relevance: 0.6 + i / 100, ageH: i }));
            const shown = { [`fact:${rows[0]._id}`]: NOW - 1000 };
            const ids = run(rows, shown).cards.map((c) => (c.kind === 'fact' ? c.suggestion._id : ''));
            expect(ids).toHaveLength(5);
            expect(ids[0]).toBe(rows[0]._id);
        });

        it('times out 20 s after first shown, not before', () => {
            const p = row({ factIds: ['f'], status: 'reason_pending', reason: '' });
            expect(why(run([p], { [`fact:${p._id}`]: NOW - 19_000 }))[0]).toEqual([p._id, 'writing', false]);
            expect(why(run([p], { [`fact:${p._id}`]: NOW - 20_000 }))[0]).toEqual([p._id, 'timedOut', false]);
        });

        it('leaves out terminal and stale rows', () => {
            const rows = [
                row({ factIds: ['f'], status: 'excluded' }),
                row({ factIds: ['f'], status: 'already_read' }),
                row({ factIds: ['f'], ageH: 49 }),
                row({ factIds: ['other'] }),
            ];
            expect(run(rows).cards).toHaveLength(0);
        });

        it('with no rows, looks until a sync that started after its topics landed has finished, or 2 min pass', () => {
            const at = (topicsReadyAt: number | null, syncedFrom: number | null, createdAt = NOW - 10_000) =>
                buildOnboardingNewsGroups(base({ facts: [{ ...fact, createdAt, topicsReadyAt }], syncedFrom })).find(
                    (g) => g.key === 'fact:f',
                )!.status;
            expect(at(null, NOW - 1_000)).toBe('loading'); // topics still being made
            expect(at(NOW - 5_000, NOW - 6_000)).toBe('loading'); // that sync started before the topics
            expect(at(NOW - 5_000, NOW - 4_000)).toBe('empty'); // a sync with the topics found nothing
            expect(at(null, null, NOW - 120_000)).toBe('empty'); // the cap
        });

        it('a kept row with no note is done; a note that failed for good is discarded at any relevance', () => {
            const quiet = row({ factIds: ['f'], relevance: 0.8, reason: '' });
            const failed = row({ factIds: ['f'], status: 'reason_skipped', relevance: 0.8, reason: '' });
            expect(why(run([quiet, failed]))).toEqual([[quiet._id, 'done', false]]);
        });

        it('a discarded card is leaving if it was shown, left out if not; an all-discarded group is empty', () => {
            const shownLow = row({ factIds: ['f'], relevance: 0.2, reason: '' });
            const unseenLow = row({ factIds: ['f'], relevance: 0.1, reason: '' });
            const g = run([shownLow, unseenLow], { [`fact:${shownLow._id}`]: NOW - 1000 });
            expect(why(g)).toEqual([[shownLow._id, 'done', true]]);
            expect(g.status).toBe('empty');
            const good = row({ factIds: ['f'] });
            expect(run([shownLow, good], { [`fact:${shownLow._id}`]: NOW - 1000 }).status).toBe('ready');
        });
    });

    it('sources: one group per picked publication, newest pick on top, its topic-matched rows newest first, top 5, starred', () => {
        const topic = [{ topicId: 't1', text: 'x' }];
        const mine = [1, 2, 3, 4, 5, 6].map((i) =>
            row({ ageH: i, publication_name: i % 2 ? '  the  Daily ' : 'Daily Alt', matchedTopics: topic }),
        );
        const headlineOnly = row({ publication_name: 'The Daily', matchedTopics: [{ topicId: null, text: 'h' }] });
        const other = row({ publication_name: 'Other Times', matchedTopics: topic });
        const daily = { key: 'publisher:p1', publisherId: 'p1', names: ['The Daily', 'Daily Alt'], label: 'The Daily', createdAt: 500 };
        const times = { key: 'name:other times', publisherId: null, names: ['Other Times'], label: 'Other Times', createdAt: 600 };
        const groups = buildOnboardingNewsGroups(
            base({ suggestions: [...mine, headlineOnly, other], preferredSources: [daily, times] }),
        );
        expect(groups.map((g) => g.key)).toEqual(['source:name:other times', 'source:publisher:p1', 'world']);
        expect(groups[1]).toMatchObject({
            kind: 'sources',
            subject: 'The Daily',
            source: { key: 'publisher:p1', publisherId: 'p1', names: ['The Daily', 'Daily Alt'] },
        });
        const cards = groups[1].cards;
        expect(cards.map((c) => (c.kind === 'row' ? c.suggestion._id : ''))).toEqual(mine.slice(0, 5).map((m) => m._id));
        expect(cards.every((c) => c.kind === 'row' && c.starred === true)).toBe(true);
        expect(groups[0].cards.map((c) => (c.kind === 'row' ? c.suggestion._id : ''))).toEqual([other._id]);
        expect(buildOnboardingNewsGroups(base()).some((g) => g.kind === 'sources')).toBe(false);
    });

    it('passes the headline page status through and marks an empty ready page empty', () => {
        expect(buildOnboardingNewsGroups(base({ world: { status: 'offline', articles: [] } }))[0].status).toBe('offline');
        expect(buildOnboardingNewsGroups(base({ world: { status: 'ready', articles: [] } }))[0].status).toBe('empty');
    });
});
