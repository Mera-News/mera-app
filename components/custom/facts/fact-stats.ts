// The numbers on a fact card, from that fact's row of the Feed's selector. Pure.
import { isNotRead } from '@/lib/feed-ordering/pending-visibility';
import { isReadStory, type ReadSnapshot } from '@/lib/feed-ordering/read-snapshot';
import { bandOf } from '@/lib/news-harness/feed-select/ownership';
import type { FactRow } from '@/lib/stores/fact-rows-selector';

export interface FactStats {
  /** Unread and scored; emergency is high. */
  high: number;
  medium: number;
  low: number;
  /** The three above, plus unread ones still waiting for a score. */
  unread: number;
  /** At least one of them waits for its first try. */
  waiting: boolean;
  /** Newest unread, publication time. */
  newestMs: number | null;
  /** Newest of all, else the topics' last signal. */
  lastNewMs: number | null;
  /** Active, weight above 0; null = not read yet. */
  topics: number | null;
}

export interface FactTopics {
  count: number;
  lastSignalMs: number | null;
}

/** Null until what was read is known, so a card never shows a wrong number. */
export function factStats(
  row: FactRow | undefined,
  read: ReadSnapshot | undefined,
  topics: FactTopics | undefined,
): FactStats | null {
  if (!read) return null;
  const s: FactStats = {
    high: 0,
    medium: 0,
    low: 0,
    unread: 0,
    waiting: false,
    newestMs: null,
    lastNewMs: null,
    topics: topics?.count ?? null,
  };
  for (const { data } of row?.groups ?? []) {
    const ms = Date.parse(data.firstPubDate) || Date.parse(data.createdAt) || null;
    if (ms !== null && ms > (s.lastNewMs ?? 0)) s.lastNewMs = ms;
    if (isReadStory(data, read)) continue;
    s.unread += 1;
    if (ms !== null && ms > (s.newestMs ?? 0)) s.newestMs = ms;
    if (isNotRead(data)) {
      if (data.scoreFailedAt == null) s.waiting = true;
      continue;
    }
    const band = bandOf(data.relevance);
    if (band === 'EMERGENCY' || band === 'HIGH') s.high += 1;
    else if (band === 'MEDIUM') s.medium += 1;
    else if (band === 'LOW') s.low += 1;
  }
  s.lastNewMs ??= topics?.lastSignalMs ?? null;
  return s;
}

/** Every story the fact's page lists under All, discarded ones too. */
export function articleCount(row: FactRow | undefined): number {
  return (row?.groups.length ?? 0) + (row?.discarded?.length ?? 0);
}
