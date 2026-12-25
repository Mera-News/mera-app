// The persona snapshots (topics, facts, locations) that the Interests page's
// section selector and One interest read, kept FRESH.
//
// Both screens used to load them once: the sections list only when
// `hasGeneratedInterests` or `suggestions.length` changed, the fact feed only
// on mount. A fact added in chat changes neither, so its new topic ids were
// unknown to the selector and its stories could not claim a section until the
// app restarted. This reloads on:
//   - any facts-table change (`observeFacts`, which emits on in-place column
//     writes too). Topic generation inserts the topics BEFORE it stamps the
//     fact's `topics_status` 'done' (topic-generation-status-service), so the
//     emission that follows the stamp reads the new topics.
//   - any locations-table change (a residence move changes headline sections).
//   - the screen gaining focus. Topic-only edits (review, retire) never touch
//     the facts table, so focus is what catches those.
//   - whatever extra `deps` the caller passes (Interests keeps its
//     suggestion-count trigger).
// Emissions are debounced: a fact commit writes several rows in a burst.
//
// This is the IN-SESSION half of F20 only. On device the missing interests had
// no rows at or above the render gate at all, which no reload can fix.

import { observeFacts } from '@/lib/database/services/fact-service';
import { observeAll as observeLocations } from '@/lib/database/services/location-service';
import logger from '@/lib/logger';
import { loadSectionSnapshots, type SectionSnapshots } from '@/lib/stores/section-snapshots';
import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { skip } from 'rxjs/operators';

const SNAPSHOT_RELOAD_DEBOUNCE_MS = 300;

/** Every focus reloads the snapshots; an identical reload must not hand the
 *  sections list a new object, or every section re-renders on each return
 *  to the page. Maps compare by entries; the inputs are a few dozen short rows. */
export function snapshotsEqual(a: SectionSnapshots, b: SectionSnapshots): boolean {
  const key = (s: SectionSnapshots) =>
    JSON.stringify([
      [...s.topics.entries()],
      [...s.facts.entries()],
      [...s.locations.entries()],
      [...s.factStatements.entries()],
      s.hasTopics,
    ]);
  return key(a) === key(b);
}

export function useSectionSnapshots(
  screen: string,
  deps: readonly unknown[] = [],
  /** False reads nothing and watches nothing; the last answer stays until it is true again. */
  enabled = true,
): SectionSnapshots | null {
  const [snapshots, setSnapshots] = useState<SectionSnapshots | null>(null);
  const [version, setVersion] = useState(0);
  const isFocused = useIsFocused();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Table changes bump a version, debounced.
  useEffect(() => {
    if (!enabled) return undefined;
    const bump = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        setVersion((v) => v + 1);
      }, SNAPSHOT_RELOAD_DEBOUNCE_MS);
    };
    const onError = (err: unknown) =>
      logger.captureException(err, { tags: { screen, method: 'observeSectionInputs' } });
    // skip(1): a WatermelonDB query emits its CURRENT rows on subscribe, which
    // is not a change. Without the skip every mount (every "Next" hop too)
    // loaded the snapshots a second time 300ms after the first.
    const facts = observeFacts().pipe(skip(1)).subscribe({ next: bump, error: onError });
    const locations = observeLocations().pipe(skip(1)).subscribe({ next: bump, error: onError });
    return () => {
      facts.unsubscribe();
      locations.unsubscribe();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [screen, enabled]);

  useEffect(() => {
    if (!isFocused || !enabled) return;
    let cancelled = false;
    loadSectionSnapshots()
      .then((s) => {
        if (!cancelled) setSnapshots((prev) => (prev && snapshotsEqual(prev, s) ? prev : s));
      })
      .catch((err: unknown) => {
        logger.captureException(err, { tags: { screen, method: 'loadSectionSnapshots' } });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFocused, enabled, version, screen, ...deps]);

  return snapshots;
}
