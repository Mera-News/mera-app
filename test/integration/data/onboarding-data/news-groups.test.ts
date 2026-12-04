// The onboarding news group builder: ordering, the card cap, follow/fact rules.
import type { NewsArticle } from '@/lib/generated/graphql-types';
import { buildOnboardingNewsGroups, GROUP_CARD_CAP, pageGroup, type NewsGroupInput } from '@/lib/onboarding-data/news-groups';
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
    world: { status: 'ready', articles: Array.from({ length: GROUP_CARD_CAP + 2 }, (_, i) => article(`w${i + 1}`)) },
    country: null,
    suggestions: [],
    facts: [],
    stories: [],
    syncedFrom: null,
    now: NOW,
    shown: {},
    ...over,
});

describe('onboarding news groups', () => {
    it('orders newest answer first, world last, and caps each group', () => {
        const groups = buildOnboardingNewsGroups(
            base({
                country: { status: 'ready', articles: Array.from({ length: GROUP_CARD_CAP + 1 }, (_, i) => article(`c${i + 1}`)), createdAt: 100 },
                stories: [{ id: 'st', label: 'Story', topicId: 't1', memberIds: [], createdAt: 200 }],
                facts: [{ id: 'f', statement: 'Fact', createdAt: 300, topicsReadyAt: 300 }],
            }),
        );
        expect(groups.map((g) => g.key)).toEqual(['fact:f', 'follow:st', 'country', 'world']);
        expect(groups[2].cards).toHaveLength(GROUP_CARD_CAP);
        expect(groups[3].cards).toHaveLength(GROUP_CARD_CAP);
        expect(groups[3].createdAt).toBe(0);
    });

    it('follow: matches the topic id, newest first, capped; falls back to member ids; empty otherwise', () => {
        const hits = Array.from({ length: GROUP_CARD_CAP + 1 }, (_, i) => row({ ageH: i + 1, matchedTopics: [{ topicId: 't1', text: 'x' }] }));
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
            hits.slice(0, GROUP_CARD_CAP).map((h) => h._id),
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

        it('shows every fetched row, best score first: unscored and Low ones too', () => {
            const unscored = row({ factIds: ['f'], status: 'unscored', relevance: 0, reason: '', ageH: 1 });
            const pending = row({ factIds: ['f'], status: 'reason_pending', reason: '', ageH: 2 });
            const lo = row({ factIds: ['f'], relevance: 0.5, ageH: 3 });
            const hi = row({ factIds: ['f'], relevance: 0.9, ageH: 4 });
            const g = run([unscored, pending, lo, hi]);
            expect(why(g)).toEqual([
                [hi._id, 'done', false],
                [pending._id, 'writing', false],
                [lo._id, 'done', false],
                [unscored._id, 'reading', false],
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

        it('shows at most the cap, the ones already shown first', () => {
            const rows = Array.from({ length: GROUP_CARD_CAP + 1 }, (_, i) => row({ factIds: ['f'], relevance: 0.6 + (i + 1) / 100, ageH: i + 1 }));
            const shown = { [`fact:${rows[0]._id}`]: NOW - 1000 };
            const ids = run(rows, shown).cards.map((c) => (c.kind === 'fact' ? c.suggestion._id : ''));
            expect(ids).toHaveLength(GROUP_CARD_CAP);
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

        it('a kept row with no note and a note that failed for good both show as done', () => {
            const quiet = row({ factIds: ['f'], relevance: 0.8, reason: '' });
            const failed = row({ factIds: ['f'], status: 'reason_skipped', relevance: 0.8, reason: '' });
            expect(why(run([quiet, failed]))).toEqual([
                [quiet._id, 'done', false],
                [failed._id, 'done', false],
            ]);
        });

        it('a shown card stays when it drops below the gate, and a Low card still shows: the group stays ready', () => {
            const shownLow = row({ factIds: ['f'], relevance: 0.2, reason: '' });
            const unseenLow = row({ factIds: ['f'], relevance: 0.1, reason: '' });
            const g = run([shownLow, unseenLow], { [`fact:${shownLow._id}`]: NOW - 1000 });
            expect(why(g)).toEqual([
                [shownLow._id, 'done', false],
                [unseenLow._id, 'done', false],
            ]);
            expect(g.status).toBe('ready');
        });
    });

    it('builds no sources group: Sources shows no news', () => {
        const groups = buildOnboardingNewsGroups(base({ suggestions: [row({ publication_name: 'The Daily', matchedTopics: [{ topicId: 't1', text: 'x' }] })] }));
        expect(groups.some((g) => (g.kind as string) === 'sources')).toBe(false);
    });

    it('pageGroup: world and country by kind; follow and fact the nth oldest, undefined when missing', () => {
        const groups = buildOnboardingNewsGroups(
            base({
                country: { status: 'ready', articles: [article('c1')], createdAt: 50, subject: 'NL' },
                stories: [
                    { id: 's2', label: 'Second', topicId: 't2', memberIds: [], createdAt: 300 },
                    { id: 's1', label: 'First', topicId: 't1', memberIds: [], createdAt: 100 },
                ],
                facts: [
                    { id: 'f2', statement: 'Cycles', createdAt: 400, topicsReadyAt: null },
                    { id: 'f1', statement: 'Works in fintech', createdAt: 200, topicsReadyAt: null },
                ],
            }),
        );
        expect(pageGroup(groups, 'world')?.key).toBe('world');
        expect(pageGroup(groups, 'country')?.key).toBe('country');
        expect(pageGroup(groups, 'follow')?.subject).toBe('First');
        expect(pageGroup(groups, 'follow', 2)?.subject).toBe('Second');
        expect(pageGroup(groups, 'fact', 1)?.subject).toBe('Works in fintech');
        expect(pageGroup(groups, 'fact', 2)?.subject).toBe('Cycles');
        expect(pageGroup(groups.filter((g) => g.kind !== 'fact'), 'fact')).toBeUndefined();
        expect(pageGroup(groups.filter((g) => g.key !== 'follow:s2'), 'follow', 2)).toBeUndefined();
    });

    it('passes the headline page status through and marks an empty ready page empty', () => {
        expect(buildOnboardingNewsGroups(base({ world: { status: 'offline', articles: [] } }))[0].status).toBe('offline');
        expect(buildOnboardingNewsGroups(base({ world: { status: 'ready', articles: [] } }))[0].status).toBe('empty');
    });
});
