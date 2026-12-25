// The numbers on a fact card, from one fact's row and what the reader has read.
import { articleCount, factStats } from '@/components/custom/facts/fact-stats';
import { ArticleSuggestionStatus } from '@/lib/database/article-suggestion-status';
import { buildReadSnapshot } from '@/lib/feed-ordering/read-snapshot';
import type { FactRow } from '@/lib/stores/fact-rows-selector';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';

const H = 3_600_000;
const NOW = 1_000_000_000_000;
const at = (h: number) => new Date(NOW - h * H).toISOString();

const story = (id: string, relevance: number, ageH = 1, extra: Partial<ForYouSuggestion> = {}) =>
  ({
    _id: id,
    articleId: id,
    clusters: [],
    relevance,
    status: ArticleSuggestionStatus.Complete,
    firstPubDate: at(ageH),
    createdAt: at(ageH + 1),
    ...extra,
  }) as ForYouSuggestion;
const unscored = (id: string, extra: Partial<ForYouSuggestion> = {}) =>
  story(id, 0, 1, { status: ArticleSuggestionStatus.Unscored, ...extra });
const row = (stories: ForYouSuggestion[], discarded: ForYouSuggestion[] = []) =>
  ({
    groups: stories.map((data) => ({ data, members: [] })),
    discarded: discarded.map((data) => ({ data, members: [] })),
  }) as unknown as FactRow;
const nothingRead = buildReadSnapshot({}, [], []);
const topics = { count: 4, lastSignalMs: NOW - 90 * H };
const many = (prefix: string, n: number, relevance: number) =>
  Array.from({ length: n }, (_, i) => story(`${prefix}${i}`, relevance, i + 2));

it('counts unread stories by level', () => {
  const s = factStats(row([...many('h', 1, 0.85), ...many('m', 3, 0.65), ...many('l', 5, 0.45)]), nothingRead, topics);
  expect(s).toMatchObject({ high: 1, medium: 3, low: 5, unread: 9, waiting: false, topics: 4 });
});

it('counts an emergency as high', () => {
  expect(factStats(row([story('e', 1.2)]), nothingRead, topics)).toMatchObject({ high: 1, unread: 1 });
});

it('leaves out a story opened, seen on the Feed, or a copy of a read one', () => {
  const opened = story('opened', 0.9);
  const seen = story('seen', 0.9);
  const first = story('first', 0.9, 1, { storyKey: 'k1' });
  const copy = story('copy', 0.9, 1, { storyKey: 'k1' });
  const read = buildReadSnapshot({ seen: { state: 'skipped', at: NOW } }, ['opened', 'first'], [first, copy]);
  expect(factStats(row([opened, seen, copy]), read, topics)).toMatchObject({ high: 0, unread: 0, newestMs: null });
});

it('counts an unscored story in the total only, and waits for it unless its read failed', () => {
  expect(factStats(row([unscored('u')]), nothingRead, topics)).toMatchObject({
    high: 0,
    medium: 0,
    low: 0,
    unread: 1,
    waiting: true,
  });
  expect(factStats(row([unscored('u', { scoreFailedAt: NOW })]), nothingRead, topics)).toMatchObject({
    unread: 1,
    waiting: false,
  });
});

it('never counts a discarded story, though the page lists it', () => {
  const r = row([story('a', 0.9)], [story('d', 0.1)]);
  expect(factStats(r, nothingRead, topics)).toMatchObject({ unread: 1, high: 1, low: 0 });
  expect(articleCount(r)).toBe(2);
  expect(articleCount(undefined)).toBe(0);
});

it('dates the newest unread by publication, else by when it arrived', () => {
  const r = row([story('old', 0.9, 5), story('undated', 0.9, 1, { firstPubDate: '' })]);
  expect(factStats(r, nothingRead, topics)).toMatchObject({ newestMs: NOW - 2 * H, lastNewMs: NOW - 2 * H });
});

it('keeps the last new one when all are read, and falls back to the topics signal', () => {
  const read = buildReadSnapshot({}, ['a'], []);
  expect(factStats(row([story('a', 0.9, 3)]), read, topics)).toMatchObject({
    unread: 0,
    newestMs: null,
    lastNewMs: NOW - 3 * H,
  });
  expect(factStats(undefined, read, topics)).toMatchObject({ newestMs: null, lastNewMs: topics.lastSignalMs });
  expect(factStats(undefined, read, undefined)).toMatchObject({ lastNewMs: null, topics: null });
});

it('gives nothing before there is a read snapshot', () => {
  expect(factStats(row([story('a', 0.9)]), undefined, topics)).toBeNull();
});
