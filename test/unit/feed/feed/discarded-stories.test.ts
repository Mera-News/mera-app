// Discarded by Mera: the stories Mera read and scored below the gate, and the not-read tail's cap.
import {
  buildDiscardedStories,
  foldNotReadTail,
  newNotReadTailSession,
  TAIL_RENDER_CAP,
} from '@/components/custom/feed/not-read-tail';
import { ArticleSuggestionStatus as S } from '@/lib/database/article-suggestion-status';
import { buildFeedList } from '@/lib/stores/feed-list-selector';
import type { ClusterMembership, ForYouSuggestion } from '@/lib/stores/for-you-store';

/** The tail's mechanics, for rows Mera tried and left unscored (every not-read row admitted). */
const fold = (...a: [Parameters<typeof foldNotReadTail>[0], Parameters<typeof foldNotReadTail>[1], number?]) =>
  foldNotReadTail(a[0], a[1], a[2], () => true);

const NOW = 1_000_000_000_000;
const H = 3_600_000;

let seq = 0;
function sugg(o: Partial<ForYouSuggestion> & { ageH?: number } = {}): ForYouSuggestion {
  seq += 1;
  const id = o._id ?? `s${seq}`;
  return {
    _id: id,
    articleId: o.articleId ?? id,
    clusters: o.clusters ?? [],
    relevance: o.relevance ?? 0.2,
    reason: o.reason ?? null,
    status: o.status ?? S.Complete,
    country_code: null,
    language_code: 'en',
    publication_name: o.publication_name ?? 'Pub',
    title_en: o.title_en ?? `${id}zq w${seq}a w${seq}b w${seq}c`,
    title_original: null,
    description_en: null,
    article_url: null,
    image_url: null,
    userTopicIds: [],
    createdAt: new Date(NOW - H).toISOString(),
    firstPubDate: new Date(NOW - (o.ageH ?? 1) * H).toISOString(),
    rawScore: 0.5,
    eventType: null,
    headlineScope: null,
    matchedTopics: [],
    factIds: [],
    scoredAt: null,
  } as ForYouSuggestion;
}
const cluster = (id: string): ClusterMembership => ({ clusterId: `run-${id}`, confidence: 0.9, stableClusterId: id });
const ids = (xs: readonly { id: string }[]) => xs.map((x) => x.id);

describe('buildDiscardedStories', () => {
  it('holds rows Mera read below the gate: complete or reason_skipped, ineligible (relevance 0) included', () => {
    const pool = [
      sugg({ _id: 'low', relevance: 0.2 }),
      sugg({ _id: 'zero', relevance: 0 }),
      sugg({ _id: 'skipped', relevance: 0.3, status: S.ReasonSkipped }),
      sugg({ _id: 'pick', relevance: 0.6, reason: 'why' }),
      sugg({ _id: 'atGate', relevance: 0.4, reason: 'why' }),
      sugg({ _id: 'unscored', relevance: 0, status: S.Unscored }),
      sugg({ _id: 'pending', relevance: 0.2, status: S.ReasonPending }),
      sugg({ _id: 'excluded', relevance: 0, status: S.Excluded }),
      sugg({ _id: 'read', relevance: 0, status: S.AlreadyRead }),
    ];
    expect(ids(buildDiscardedStories(pool, null, NOW).rows).sort()).toEqual(['low', 'skipped', 'zero']);
  });

  it('stays inside the 48h window', () => {
    const pool = [sugg({ _id: 'in', ageH: 47 }), sugg({ _id: 'out', ageH: 49 })];
    expect(ids(buildDiscardedStories(pool, null, NOW).rows)).toEqual(['in']);
  });

  it('groups members of one story into one card, like the main list', () => {
    const pool = [
      sugg({ _id: 'a', clusters: [cluster('story')] }),
      sugg({ _id: 'b', clusters: [cluster('story')] }),
      sugg({ _id: 'c' }),
    ];
    const { rows, total } = buildDiscardedStories(pool, null, NOW);
    expect(total).toBe(2);
    expect(rows.find((r) => r.memberIds.includes('a'))?.memberCount).toBe(2);
  });

  it('never holds a story the Feed already shows: a sibling of a pick, a pending or a not-read article stays out', () => {
    const pool = [
      sugg({ _id: 'pick', relevance: 0.7, reason: 'why', clusters: [cluster('picked')] }),
      sugg({ _id: 'pickSib', relevance: 0.2, clusters: [cluster('picked')] }),
      sugg({ _id: 'pending', relevance: 0.6, status: S.ReasonPending, clusters: [cluster('writing')] }),
      sugg({ _id: 'pendingSib', relevance: 0.1, clusters: [cluster('writing')] }),
      sugg({ _id: 'unread', relevance: 0, status: S.Unscored, clusters: [cluster('tail')] }),
      sugg({ _id: 'unreadSib', relevance: 0.2, clusters: [cluster('tail')] }),
      sugg({ _id: 'alone', relevance: 0.2 }),
    ];
    const { rows, total } = buildDiscardedStories(pool, null, NOW);
    expect(ids(rows)).toEqual(['alone']);
    expect(total).toBe(1);
  });

  it('is newest published first and uncapped, with the true count', () => {
    const pool = Array.from({ length: TAIL_RENDER_CAP + 3 }, (_, i) => sugg({ _id: `d${i}`, ageH: 1 + i * 0.1 }));
    const { rows, total } = buildDiscardedStories(pool, null, NOW);
    expect(rows).toHaveLength(TAIL_RENDER_CAP + 3);
    expect(total).toBe(TAIL_RENDER_CAP + 3);
    expect(rows[0].id).toBe('d0');
    expect(rows[1].id).toBe('d1');
  });
});

describe("the not-read tail's cap", () => {
  it('a not-read tail past the render cap counts what it leaves out', () => {
    const many = Array.from({ length: TAIL_RENDER_CAP + 7 }, (_, i) =>
      sugg({ _id: `u${i}`, status: S.Unscored, relevance: 0, ageH: 1 + i * 0.1 }),
    );
    const candidates = buildFeedList(many, new Set(), NOW, null, { includeUnscored: true });
    const folded = fold(newNotReadTailSession(), candidates);
    expect(folded.tail).toHaveLength(TAIL_RENDER_CAP);
    expect(folded.overflow).toBe(7);
  });

  it('a tail exactly at the cap has no overflow', () => {
    const exact = Array.from({ length: TAIL_RENDER_CAP }, (_, i) =>
      sugg({ _id: `e${i}`, status: S.Unscored, relevance: 0, ageH: 1 + i * 0.1 }),
    );
    const candidates = buildFeedList(exact, new Set(), NOW, null, { includeUnscored: true });
    expect(fold(newNotReadTailSession(), candidates).overflow).toBe(0);
  });
});
