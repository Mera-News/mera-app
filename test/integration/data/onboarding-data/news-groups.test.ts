// The onboarding news group builder: ordering, the card cap, follow and fact rows, the waiting states.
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
        const status = (syncedFrom: number | null, checkedAt: number | null = NOW - 1_000) =>
            buildOnboardingNewsGroups(base({ stories: [{ ...story, checkedAt }], syncedFrom }))[0].status;
        expect(status(null)).toBe('loading');
        expect(status(NOW - 6_000)).toBe('loading'); // started before the follow
        expect(status(NOW - 4_000)).toBe('empty'); // a sync after the follow, reconciled, found nothing
        // The sync finished but its reconcile (fire and forget) has not grown the story yet.
        expect(status(NOW - 4_000, null)).toBe('loading');
        expect(status(NOW - 4_000, NOW - 4_500)).toBe('loading'); // checked by an earlier sync's reconcile
    });

    it('follow: a row the story already holds (member id) shows although it never stored the story topic id', () => {
        // Coverage already on the phone when a story is followed never gains the new topic id.
        const held = row({ matchedTopics: [] });
        const story = { id: 'm', label: 'M', topicId: 't9', memberIds: [held.articleId], createdAt: NOW - 5_000, checkedAt: NOW - 1_000 };
        const g = buildOnboardingNewsGroups(base({ stories: [story], suggestions: [held], syncedFrom: NOW - 4_000 }))[0];
        expect(g.status).toBe('ready');
        expect(g.cards).toHaveLength(1);
    });

    describe('fact', () => {
        const fact = { id: 'f', statement: 'I like jazz', createdAt: 10, topicsReadyAt: 10 };
        const run = (rows: ForYouSuggestion[], now = NOW) =>
            buildOnboardingNewsGroups(base({ facts: [fact], suggestions: rows, now })).find((g) => g.key === 'fact:f')!;
        const ids = (g: ReturnType<typeof run>) => g.cards.map((c) => (c.kind === 'row' ? c.suggestion._id : ''));

        it('holds every fetched row, scored or not, newest first, and names its fact', () => {
            const older = row({ factIds: ['f'], relevance: 0.9, ageH: 3 });
            const unscored = row({ factIds: ['f'], status: 'unscored', relevance: 0, reason: '', ageH: 1 });
            const g = run([older, unscored]);
            expect(ids(g)).toEqual([unscored._id, older._id]);
            expect(g.status).toBe('ready');
            expect(g.factId).toBe('f');
        });

        it('caps the rows', () => {
            const rows = Array.from({ length: GROUP_CARD_CAP + 1 }, (_, i) => row({ factIds: ['f'], ageH: i + 1 }));
            expect(run(rows).cards).toHaveLength(GROUP_CARD_CAP);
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
