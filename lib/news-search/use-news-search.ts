// useNewsSearch — debounced state machine for the full-screen Search route.
//
// Owns the query text, the debounced/min-length-gated fetch, and an
// out-of-order-response guard, so SearchScreen and its UI can stay
// presentational. The query is React state only: nothing typed is stored
// (a source scan in world/__tests__/SearchScreen.test.tsx pins it). Mirrors SourcesL1CountryList's publisher-search effect
// (debounce + 2-char floor + monotonic request id) rather than the generic
// `useDebouncedValue` hook: that hook debounces the VALUE, which would still
// flash stale results while a user is mid-delete back below the minimum
// length. Here, dropping below the minimum clears the panel immediately —
// only the actual network fetch is debounced.
//
// Results come a page at a time: `loadMore` appends the next one under the rows
// already shown, and the request id drops a page of a superseded query.
//
// Never throws out of the hook: `searchNewsPage` itself never rejects (see
// search-news-service.ts), and the `.catch` below is defence in depth only.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { NewsSearchHit } from '@/lib/generated/graphql-types';
import logger from '@/lib/logger';
import {
  SEARCH_NEWS_MIN_QUERY_LENGTH,
  searchNewsPage,
  type NewsSearchErrorKind,
} from '@/lib/news-search/search-news-service';

/** Trailing-edge debounce window before a query fires. */
export const NEWS_SEARCH_DEBOUNCE_MS = 300;

export type NewsSearchStatus = 'idle' | 'loading' | 'success' | 'error';

/** The state of the page after the rows shown. */
export type NewsSearchMore = 'idle' | 'loading' | 'error';

export interface UseNewsSearchResult {
  /** Raw, unedited input text. */
  readonly query: string;
  readonly setQuery: (next: string) => void;
  /** Clears the query and returns the hook to its idle, pre-search state. */
  readonly clear: () => void;
  readonly status: NewsSearchStatus;
  readonly hits: NewsSearchHit[];
  readonly more: NewsSearchMore;
  /** Appends the next page. A no-op at the end, while one is on its way, and after a failed one. */
  readonly loadMore: () => void;
  /** Asks for the failed page again. */
  readonly retryMore: () => void;
  /** Populated only when `status === 'error'`. */
  readonly errorKind: NewsSearchErrorKind | null;
  /**
   * Re-runs the search for the current query immediately, bypassing the
   * debounce — the error state's "try again" action. A no-op below the
   * minimum length (nothing to retry).
   */
  readonly retry: () => void;
  /**
   * True as soon as the user has typed anything — the trimmed query need not
   * yet meet the server's minimum length. The screen uses this to decide
   * whether to show the search panel at all vs. its normal scope-chip content;
   * `status` alone can't answer that because `status` stays `'idle'` for a
   * one-character query too.
   */
  readonly isActive: boolean;
}

export function useNewsSearch(debounceMs: number = NEWS_SEARCH_DEBOUNCE_MS): UseNewsSearchResult {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<NewsSearchStatus>('idle');
  const [hits, setHits] = useState<NewsSearchHit[]>([]);
  const [errorKind, setErrorKind] = useState<NewsSearchErrorKind | null>(null);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Monotonic id — guards against a slow, now-superseded response landing
  // after a faster later one and clobbering it (classic debounced-typing race).
  const requestIdRef = useRef(0);
  // What the next page needs: whose it is, where it starts, and how the last ask went.
  const [more, setMore] = useState<NewsSearchMore>('idle');
  const moreRef = useRef<NewsSearchMore>('idle');
  const queryRef = useRef('');
  const cursorRef = useRef<string | null>(null);
  const hitsRef = useRef<NewsSearchHit[]>([]);

  const showMore = useCallback((next: NewsSearchMore) => {
    moreRef.current = next;
    setMore(next);
  }, []);

  const showHits = useCallback((next: NewsSearchHit[]) => {
    hitsRef.current = next;
    setHits(next);
  }, []);

  const trimmed = query.trim();

  // Fires the actual fetch and lands its result — shared by the debounced
  // effect below and by `retry`, which calls it directly with a fresh
  // request id to skip the debounce.
  const runSearch = useCallback((q: string, requestId: number) => {
    const fail = (kind: NewsSearchErrorKind) => {
      showHits([]);
      setErrorKind(kind);
      setStatus('error');
    };
    searchNewsPage(q)
      .then((result) => {
        if (requestIdRef.current !== requestId) return; // superseded
        if (!result.ok) return fail(result.kind);
        queryRef.current = q;
        cursorRef.current = result.nextCursor;
        showHits(result.hits);
        setStatus('success');
      })
      .catch((error: unknown) => {
        if (requestIdRef.current !== requestId) return;
        logger.captureException(error, {
          tags: { hook: 'use-news-search', method: 'searchNewsPage' },
        });
        fail('unknown');
      });
  }, [showHits]);

  const fetchNextPage = useCallback(() => {
    const requestId = requestIdRef.current;
    const after = cursorRef.current;
    if (!after) return;
    showMore('loading');
    searchNewsPage(queryRef.current, after)
      .then((result) => {
        if (requestIdRef.current !== requestId) return;
        if (!result.ok) return showMore('error');
        cursorRef.current = result.nextCursor;
        const seen = new Set(hitsRef.current.map((h) => h._id));
        const fresh = result.hits.filter((h) => !seen.has(h._id));
        // A page that adds nothing grows no list, so no scroll would ask for the one after it.
        if (fresh.length === 0 && result.nextCursor) return fetchNextPage();
        showHits([...hitsRef.current, ...fresh]);
        showMore('idle');
      })
      .catch((error: unknown) => {
        if (requestIdRef.current !== requestId) return;
        logger.captureException(error, {
          tags: { hook: 'use-news-search', method: 'searchNewsPage' },
        });
        showMore('error');
      });
  }, [showHits, showMore]);

  const loadMore = useCallback(() => {
    if (moreRef.current === 'idle') fetchNextPage();
  }, [fetchNextPage]);

  const retryMore = useCallback(() => {
    if (moreRef.current === 'error') fetchNextPage();
  }, [fetchNextPage]);

  /** A new first page is on its way or the search is over: the old pages are nobody's. */
  const dropPages = useCallback(() => {
    cursorRef.current = null;
    showMore('idle');
  }, [showMore]);

  useEffect(() => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    dropPages();

    if (trimmed.length < SEARCH_NEWS_MIN_QUERY_LENGTH) {
      // Invalidate any in-flight request so a stale response can't land after
      // the user has already backed out of search — no debounce here, the
      // panel should clear the instant the floor is crossed downward.
      requestIdRef.current += 1;
      setStatus('idle');
      showHits([]);
      setErrorKind(null);
      return;
    }

    setStatus('loading');
    setErrorKind(null);

    const requestId = (requestIdRef.current += 1);
    const timer = setTimeout(() => runSearch(trimmed, requestId), debounceMs);
    debounceTimerRef.current = timer;

    // `timer` (not the ref) — the ref was JUST assigned above, so it is
    // provably still set at this point; closing over the local avoids an
    // always-true null check.
    return () => clearTimeout(timer);
  }, [trimmed, debounceMs, runSearch, showHits, dropPages]);

  const clear = useCallback(() => setQuery(''), []);

  const retry = useCallback(() => {
    if (trimmed.length < SEARCH_NEWS_MIN_QUERY_LENGTH) return;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    setStatus('loading');
    setErrorKind(null);
    dropPages();
    const requestId = (requestIdRef.current += 1);
    runSearch(trimmed, requestId);
  }, [trimmed, runSearch, dropPages]);

  return {
    query,
    setQuery,
    clear,
    status,
    hits,
    more,
    loadMore,
    retryMore,
    errorKind,
    retry,
    isActive: trimmed.length > 0,
  };
}

export default useNewsSearch;
