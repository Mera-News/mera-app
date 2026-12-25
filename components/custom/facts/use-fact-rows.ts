// What the fact feed does to get its rows, for all facts at once. It works only while
// `active`: an inactive page keeps the last answer. About you stays mounted beside the
// Feed, so what was read is loaded again at every activation (use-read-snapshot.ts
// reads it once per mount).
import { useEffect, useMemo, useState } from 'react';

import { useSectionSnapshots } from '@/components/custom/for-you/use-section-snapshots';
import { getSetting } from '@/lib/database/services/setting-service';
import { getAllTopicSnapshots } from '@/lib/database/services/topic-service';
import { buildReadSnapshot, parseCardState, type ReadSnapshot } from '@/lib/feed-ordering/read-snapshot';
import type { RankingContext } from '@/lib/feed-ordering/publication-tags';
import logger from '@/lib/logger';
import { DEFAULT_HARNESS_CONFIG } from '@/lib/news-harness/core/config';
import { buildFactRows, type FactRow } from '@/lib/stores/fact-rows-selector';
import { FEED_CARD_STATE_SETTING_KEY, useFeedOrderStore, type CardStateRecord } from '@/lib/stores/feed-order-store';
import { useForYouLastProcessingRunFinishedAt, useForYouSuggestions } from '@/lib/stores/selectors';
import { useOpenedStoriesStore } from '@/lib/stores/opened-stories-store';
import type { SectionSnapshots } from '@/lib/stores/section-snapshots';
import { loadUserGeoLanguageContext } from '@/lib/user-context/user-geo-language-context';

import type { FactTopics } from './fact-stats';

export interface FactRows {
  rows: ReadonlyMap<string, FactRow>;
  read: ReadSnapshot | undefined;
  topics: ReadonlyMap<string, FactTopics>;
}

interface Loaded {
  snapshots: SectionSnapshots;
  cardStates: Record<string, CardStateRecord>;
  topics: ReadonlyMap<string, FactTopics>;
  ctx: RankingContext | null;
}

async function loadTopics(): Promise<Map<string, FactTopics>> {
  const byFact = new Map<string, FactTopics>();
  for (const t of await getAllTopicSnapshots()) {
    if (!t.factId) continue;
    const entry = byFact.get(t.factId) ?? { count: 0, lastSignalMs: null };
    if (t.status === 'active' && t.weight > 0) entry.count += 1;
    if (t.lastSignalAtMs !== null && t.lastSignalAtMs > (entry.lastSignalMs ?? 0)) entry.lastSignalMs = t.lastSignalAtMs;
    byFact.set(t.factId, entry);
  }
  return byFact;
}

async function loadCardStates(): Promise<Record<string, CardStateRecord>> {
  const store = useFeedOrderStore.getState();
  if (store.hydrated) return store.cardStates;
  return parseCardState(await getSetting(FEED_CARD_STATE_SETTING_KEY).catch(() => null));
}

/** Null until the first pass. */
// A new `sessionKey` reads snapshots and topics again: a removed topic changes no fact row.
export function useFactRows(sessionKey: string, active: boolean): FactRows | null {
  const snapshots = useSectionSnapshots('FactRows', [sessionKey], active);
  const suggestions = useForYouSuggestions();
  const openedIds = useOpenedStoriesStore((s) => s.ids);
  const lastRunAt = useForYouLastProcessingRunFinishedAt();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [last, setLast] = useState<FactRows | null>(null);

  // Everything read once per activation is loaded together, so it costs one pass, not one per input.
  useEffect(() => {
    if (!active || !snapshots) return undefined;
    let live = true;
    Promise.all([
      loadCardStates(),
      loadTopics(),
      loadUserGeoLanguageContext(),
      useOpenedStoriesStore.getState().hydrate(),
    ])
      .then(([cardStates, topics, ctx]) => {
        if (live) setLoaded({ snapshots, cardStates, topics, ctx });
      })
      .catch((err: unknown) => {
        logger.captureException(err, { tags: { screen: 'FactRows', method: 'load' } });
      });
    return () => {
      live = false;
      setLoaded(null);
    };
  }, [active, snapshots, sessionKey]);

  const fresh = useMemo((): FactRows | null => {
    if (!loaded) return null;
    const read = buildReadSnapshot(loaded.cardStates, openedIds, suggestions);
    const { rows } = buildFactRows(suggestions, loaded.snapshots, openedIds, Date.now(), DEFAULT_HARNESS_CONFIG, loaded.ctx, lastRunAt, read, {
      includeReasonPending: true,
      includeUnscored: true,
      withDiscarded: true,
    });
    return { rows: new Map(rows.map((r) => [r.factId, r])), read, topics: loaded.topics };
  }, [loaded, suggestions, openedIds, lastRunAt]);
  if (fresh && fresh !== last) setLast(fresh);

  return fresh ?? last;
}
