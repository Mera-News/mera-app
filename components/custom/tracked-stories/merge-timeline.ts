// Pure tracked-story timeline builder — no React/RN dependencies so it can be
// unit-tested in isolation (extracted from StoryTimelineScreen).
//
// A tracked story's timeline is now assembled entirely from its LOCAL member
// snapshots (seeded at track time + grown by the topic reconcile each fetch
// cycle). There is no server-side archive anymore — a followed story is just a
// tracked topic. This module normalizes the local snapshots into a single
// TimelineCard shape, dedupes by articleId, and orders strictly newest-first.

import type { TrackedStoryMemberSnapshot } from '@/lib/database/models/TrackedStory';
import type { NewsArticle } from '@/lib/generated/graphql-types';
import type { UserGeoLanguageContext } from '@/lib/algorithms/geo-language-priority';
import { canonicalizeLanguageCode } from '@/lib/algorithms/language-codes';
import { makeRepCompare } from '@/lib/algorithms/representative-compare';
import { foldKeysOf } from '@/lib/tracking/story-fold-key';

/** The card shape the local member snapshots are normalized into before
 *  rendering. `pubDateMs` drives the strict newest-first ordering. */
export interface TimelineCard {
  articleId: string;
  /** English. */
  title: string;
  /** The title in the article's own language, when the snapshot has it. */
  titleOriginal?: string;
  pubDateMs: number;
  imageUrl?: string;
  publicationName?: string;
  languageCode?: string;
  countryCode?: string;
  articleUrl?: string;
  /** The server's story key, when the snapshot carries one. */
  storyKey?: string;
  /** The publication's phone reading score when the article was snapshotted; absent means unscored. */
  readingScore?: number;
}

export function localToCard(snap: TrackedStoryMemberSnapshot): TimelineCard {
  return {
    articleId: snap.articleId,
    title: snap.title ?? '',
    titleOriginal: snap.titleOriginal,
    pubDateMs: snap.pubDateMs ?? 0,
    imageUrl: snap.imageUrl,
    publicationName: snap.publicationName,
    languageCode: snap.languageCode,
    countryCode: snap.countryCode,
    storyKey: snap.storyKey,
    readingScore: snap.readingScore,
  };
}

/**
 * Build the timeline cards from a story's local member snapshots: dedupe by
 * articleId (freshest snapshot wins — reconcile snapshots carry the richer
 * fields) and sort strictly newest-first by pubDate.
 */
export function buildTimeline(local: TrackedStoryMemberSnapshot[]): TimelineCard[] {
  const byId = new Map<string, TimelineCard>();
  for (const l of local) {
    if (!l.articleId) continue;
    byId.set(l.articleId, localToCard(l));
  }
  return [...byId.values()].sort((a, b) => b.pubDateMs - a.pubDateMs);
}

/** One story on the timeline: the copy shown and the other copies of it. */
export interface TimelineEntry {
  head: TimelineCard;
  copies: TimelineCard[];
}

/**
 * Fold the per-article cards into one entry per story (display only: the
 * ledger and snapshots stay per article). Cards sharing any fold key are one
 * story, EXCEPT that a title key never joins two groups that already carry
 * different storyKeys: the server decided those are two stories. The head is
 * the copy `makeRepCompare` elects for this reader; entries sort newest head
 * first. A pure function of (cards, ctx), so it belongs in a memo, never in
 * the async load that fetched the cards.
 */
export function foldTimeline(
  cards: readonly TimelineCard[],
  userCtx: UserGeoLanguageContext | null,
): TimelineEntry[] {
  const parent = cards.map((_, i) => i);
  const skOf = new Map<number, string>(); // root -> its storyKey
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    const ka = skOf.get(ra);
    const kb = skOf.get(rb);
    if (ka && kb && ka !== kb) return;
    parent[rb] = ra;
    if (kb && !ka) skOf.set(ra, kb);
  };
  cards.forEach((c, i) => {
    if (c.storyKey) skOf.set(find(i), c.storyKey);
  });
  const holder = new Map<string, number>();
  cards.forEach((c, i) => {
    for (const key of foldKeysOf(c)) {
      const h = holder.get(key);
      if (h === undefined) holder.set(key, i);
      else union(h, i);
    }
  });

  const groups = new Map<number, TimelineCard[]>();
  cards.forEach((c, i) => {
    const r = find(i);
    groups.set(r, [...(groups.get(r) ?? []), c]);
  });
  const compare = makeRepCompare(userCtx);
  const asItem = (c: TimelineCard) => ({
    s: {
      _id: c.articleId,
      firstPubDate: c.pubDateMs ? new Date(c.pubDateMs).toISOString() : null,
      rawScore: null,
      publication_name: c.publicationName ?? null,
      country_code: c.countryCode ?? null,
      language_code: c.languageCode ?? null,
      image_url: c.imageUrl ?? null,
      readingScore: c.readingScore ?? null,
    },
  });
  return [...groups.values()]
    .map((members) => {
      const sorted = [...members].sort((a, b) => compare(asItem(a), asItem(b)));
      return { head: sorted[0], copies: sorted.slice(1) };
    })
    .sort((a, b) => b.head.pubDateMs - a.head.pubDateMs);
}

/** The story page's filter: at most one country (alpha-3 or GLOBAL), one language (canonical code) and one publication (its raw name). */
export interface TimelineFilter {
  country: string | null;
  language: string | null;
  publication: string | null;
}

/** A row of the filter sheet. `count` is the number of cards the list shows with it chosen. */
export interface FilterOption {
  value: string;
  count: number;
  /** Its flag; absent for a language. */
  countryCode?: string;
}

/**
 * The entries a filter keeps, and what each list of its sheet can offer, most cards first. An entry
 * matches when ONE of its copies has everything chosen; that copy is then shown.
 * The others stay in `copies`, so "Not part of this story" still removes every one of them.
 */
export function filterTimeline(entries: TimelineEntry[], { country, language, publication }: TimelineFilter) {
  const countries = new Map<string, FilterOption>();
  const languages = new Map<string, FilterOption>();
  const publications = new Map<string, FilterOption>();
  const add = (into: Map<string, FilterOption>, seen: Set<string>, value: string, countryCode?: string) => {
    if (seen.has(value)) return; // one card, however many copies
    seen.add(value);
    const option = into.get(value);
    if (option) option.count += 1;
    else into.set(value, { value, count: 1, countryCode });
  };
  const shown: TimelineEntry[] = [];
  for (const entry of entries) {
    const members = [entry.head, ...entry.copies];
    const inCountries = new Set<string>();
    const inLanguages = new Set<string>();
    const inPublications = new Set<string>();
    let head: TimelineCard | null = null;
    for (const c of members) {
      const spoken = canonicalizeLanguageCode(c.languageCode);
      const countryFits = !country || c.countryCode === country;
      const languageFits = !language || spoken === language;
      const publicationFits = !publication || c.publicationName === publication;
      if (languageFits && publicationFits && c.countryCode) add(countries, inCountries, c.countryCode, c.countryCode);
      if (countryFits && publicationFits && spoken) add(languages, inLanguages, spoken);
      if (countryFits && languageFits && c.publicationName?.trim()) add(publications, inPublications, c.publicationName, c.countryCode ?? '');
      if (!head && countryFits && languageFits && publicationFits) head = c;
    }
    if (head) shown.push(head === entry.head ? entry : { head, copies: members.filter((c) => c !== head) });
  }
  const mostFirst = (m: Map<string, FilterOption>) => [...m.values()].sort((a, b) => b.count - a.count);
  return {
    entries: country || language || publication ? shown.sort((a, b) => b.head.pubDateMs - a.head.pubDateMs) : entries,
    countries: mostFirst(countries),
    languages: mostFirst(languages),
    publications: mostFirst(publications),
  };
}

/** The number the story page shows: one per story, copies folded. Which copy leads does not change it. */
export function timelineCount(story: { readonly memberSnapshots?: TrackedStoryMemberSnapshot[] }): number {
  return foldTimeline(buildTimeline(story.memberSnapshots ?? []), null).length;
}

/**
 * A timeline card as the NewsArticle the compact card renders. `title` is the
 * ORIGINAL-language title and is left undefined when the snapshot has none:
 * the card passes it to TranslatableDynamic as `originalText` beside
 * `original_language_code`, and English there (with a `ja` code, say) reads as
 * "already in a Japanese reader's language", so the English is never
 * translated. Cards are lean, so fields they lack stay undefined.
 */
export function timelineCardToArticle(card: TimelineCard): NewsArticle {
  return {
    _id: card.articleId,
    title: card.titleOriginal || undefined,
    title_en_internal_only: card.title,
    pubDate: card.pubDateMs ? new Date(card.pubDateMs).toISOString() : undefined,
    image_url: card.imageUrl,
    article_url: card.articleUrl,
    original_language_code: card.languageCode,
    publicationSource:
      card.publicationName || card.countryCode
        ? ({
            _id: card.articleId,
            publication_name: card.publicationName,
            country_code: card.countryCode,
          } as NewsArticle['publicationSource'])
        : undefined,
  } as NewsArticle;
}

/**
 * A Stories row's latest headline (FinalFeedStatus #6): the newest snapshot
 * among the story's CURRENT members (`memberArticleIds`, the same filter its
 * count uses, so a disowned article never resurfaces here). Null when none.
 */
export function latestMember(
  snapshots: readonly TrackedStoryMemberSnapshot[] | undefined,
  memberIds: readonly string[] | undefined,
): TrackedStoryMemberSnapshot | null {
  const ids = new Set(memberIds ?? []);
  let best: TrackedStoryMemberSnapshot | null = null;
  for (const s of snapshots ?? []) {
    if (!ids.has(s.articleId)) continue;
    if (!best || s.pubDateMs > best.pubDateMs) best = s;
  }
  return best;
}

/** One row of the story page's list: a date heading, a story, or a stretch Mera could not check. */
export type TimelineRow =
    | { kind: 'day'; key: string; label: string }
    | { kind: 'card'; entry: TimelineEntry }
    | { kind: 'gap'; key: string; fromMs: number; toMs: number };

/**
 * The page's rows, newest first: a date heading over each day's coverage (even for one item), and
 * each check gap at its date position, just before the first story published before the gap ended.
 * A gap older than every dated story goes last. A story with no date (pubDateMs 0) places no gap.
 */
export function buildTimelineRows(
    entries: TimelineEntry[],
    gaps: readonly { fromMs: number; toMs: number }[],
    dayLabel: (pubDateMs: number) => string,
): TimelineRow[] {
    const pending = [...gaps].sort((a, b) => b.toMs - a.toMs);
    const out: TimelineRow[] = [];
    const pushGap = (g: { fromMs: number; toMs: number }) =>
        out.push({ kind: 'gap', key: `gap-${g.fromMs}-${g.toMs}`, fromMs: g.fromMs, toMs: g.toMs });
    let lastLabel = '';
    entries.forEach((entry, i) => {
        const pub = entry.head.pubDateMs;
        if (pub) {
            while (pending.length > 0 && pending[0].toMs > pub) pushGap(pending.shift()!);
            const label = dayLabel(pub);
            if (label !== lastLabel) {
                out.push({ kind: 'day', key: `day-${i}-${label}`, label });
                lastLabel = label;
            }
        }
        out.push({ kind: 'card', entry });
    });
    pending.forEach(pushGap);
    return out;
}
