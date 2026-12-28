import { useCallback, useEffect, useRef, useState } from 'react';
import { ArticleService } from '@/lib/article-service';
import {
    RelatedSortMode as GqlRelatedSortMode,
    type ArticleSummary,
    type RelatedArticleFacets,
    type RelatedArticlesContextInput,
} from '@/lib/generated/graphql-types';
import type { RelatedSortMode } from '@/lib/algorithms/related-articles-sort';
import type { UserGeoLanguageContext } from '@/lib/algorithms/geo-language-priority';
import logger from '@/lib/logger';

/**
 * How many related rows one page carries. The related list renders unvirtualized
 * inside a ScrollView and every row mounts a remote image, so the page size is
 * the render budget as much as the network one.
 */
export const RELATED_PAGE_SIZE = 10;

/**
 * The app's sort mode -> the GraphQL enum. An explicit map, not a
 * `toUpperCase()`, so adding a mode on one side without the other is a compile
 * error rather than a silent fall back to relevance.
 */
const TO_GQL_SORT: Record<RelatedSortMode, GqlRelatedSortMode> = {
    relevance: GqlRelatedSortMode.Relevance,
    oldest: GqlRelatedSortMode.Oldest,
    newest: GqlRelatedSortMode.Newest,
};

/** The reader's starred publications as the server takes them. Never log them. */
export function publicationLists(ctx: UserGeoLanguageContext | null) {
    return {
        preferredPublications: Array.from(ctx?.preferredPublications ?? []),
        subscribedPublications: Array.from(ctx?.subscribedPublications ?? []),
    };
}

/**
 * Device context -> the anonymous wire input. `Set`s become arrays; a null
 * context sends nothing at all rather than an object of nulls, so the server
 * takes its documented fail-open path.
 */
function toContextInput(
    ctx: UserGeoLanguageContext | null,
): RelatedArticlesContextInput | null {
    if (ctx === null) return null;
    return {
        homeCountryAlpha3: ctx.homeCountryAlpha3,
        otherCountriesAlpha3: ctx.otherCountriesAlpha3,
        appLanguageBase: ctx.appLanguageBase,
        preferredCountriesAlpha3: Array.from(ctx.preferredCountriesAlpha3 ?? []),
        ...publicationLists(ctx),
    };
}

interface UseRelatedPaginationInput {
    /** The article whose coverage this is. Null while it is still resolving —
     *  the hook stays idle rather than firing a query for an unknown id. */
    articleId: string | null;
    stableClusterId?: string | null;
    sortMode: RelatedSortMode;
    ctx: UserGeoLanguageContext | null;
    /** Rows the caller renders itself and must not receive again. The suggestion
     *  route passes its local siblings. Excluded SERVER-side, before ordering,
     *  so pages stay full and the country blocks are sized over what is served. */
    excludeIds?: string[];
    /** No network, no query — the related list is supplementary and an offline
     *  detail view should not log a guaranteed failure on every open. */
    isConnected: boolean;
}

interface UseRelatedPagination {
    entries: ArticleSummary[];
    /** First page in flight, nothing on screen yet. */
    isLoadingInitial: boolean;
    /** A later page in flight, rows already on screen. */
    isLoadingMore: boolean;
    hasNextPage: boolean;
    /** Wire to the scroll container's `onEndReached`. Self-guarding: safe to
     *  call repeatedly, including from `scrollToEnd`. */
    loadMore: () => void;
    /** The last fetch failed. The screen shows an error row instead of
     *  silently dropping the section. */
    error: boolean;
    /** Re-run the failed fetch. */
    retry: () => void;
    /** The latest page's facet counts, computed server-side over the exclusion
     *  set that call carried; null before the first page, after a reset, and
     *  on a server without facets. */
    facets: RelatedArticleFacets | null;
    /** The exclusion key `facets` were fetched under. */
    facetsExcludeKey: string;
}

/**
 * Paged, server-ordered related coverage for the two detail routes.
 *
 * The server owns the ordering — the country-block order ranks each block by its
 * size across the whole candidate set, so it cannot be reconstructed from one
 * page — which makes this a pure accumulate-and-append, with two things it must
 * get right:
 *
 *  - `restarted`. The server tells us the cursor stopped resolving (the story
 *    was re-clustered, or the ordered list expired) and this page starts from
 *    the top. Appending it would stack a second copy of page 1 under the pages
 *    already on screen, and nothing in the rows themselves reveals that. So a
 *    restarted page REPLACES.
 *  - The generation guard. A sort change, a new article or the exclusion set
 *    settling resets the list and the cursor, so a page still in flight belongs
 *    to the old list. Dropping it wholesale is the only correct answer;
 *    appending it would interleave two lists. Copied from `ScopeArticleList.loadMore`.
 */
export function useRelatedPagination({
    articleId,
    stableClusterId,
    sortMode,
    ctx,
    excludeIds,
    isConnected,
}: UseRelatedPaginationInput): UseRelatedPagination {
    const [entries, setEntries] = useState<ArticleSummary[]>([]);
    const [endCursor, setEndCursor] = useState<string | null>(null);
    const [hasNextPage, setHasNextPage] = useState(false);
    const [isLoadingInitial, setIsLoadingInitial] = useState(false);
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [error, setError] = useState(false);
    const [facetState, setFacetState] = useState<{ facets: RelatedArticleFacets; key: string } | null>(null);

    const generationRef = useRef(0);
    /** Pages appended since the last reset. The settle refetch below must never
     *  throw away a list the reader has already paged into. */
    const pagesLoadedRef = useRef(0);
    // Read inside callbacks rather than closed over, so changing the exclusion
    // set does not rebuild `loadMore` and re-arm the scroll container.
    const excludeRef = useRef<string[] | undefined>(excludeIds);
    excludeRef.current = excludeIds;
    const ctxRef = useRef<UserGeoLanguageContext | null>(ctx);
    ctxRef.current = ctx;
    // Connectivity is read here, not closed over: a dependency would make every
    // flip rebuild `startFromTop` and reset the list the reader has scrolled into.
    const isConnectedRef = useRef(isConnected);
    isConnectedRef.current = isConnected;

    const fetchPage = useCallback(
        async (after: string | null, generation: number) => {
            if (!articleId) return;
            const requestKey = relatedExcludeKey(excludeRef.current);
            try {
                const page = await ArticleService.getRelatedArticlesPage({
                    articleId,
                    stableClusterId,
                    sortMode: TO_GQL_SORT[sortMode],
                    context: toContextInput(ctxRef.current),
                    excludeIds: excludeRef.current,
                    first: RELATED_PAGE_SIZE,
                    after,
                });
                // A reset landed while this was in flight. Its rows belong to a
                // different ordering and its cursor to different offsets.
                if (generationRef.current !== generation) return;
                const replaces = after === null || page.restarted;
                pagesLoadedRef.current = replaces ? 1 : pagesLoadedRef.current + 1;
                setEntries((prev) => {
                    if (replaces) return dedupeById([], page.articles);
                    // Dedupe on append. A row the server re-serves on a later
                    // page (a re-clustered story shifting its offsets) would
                    // otherwise render twice under the same React key.
                    return dedupeById(prev, page.articles);
                });
                // Every page carries facets for the exclusion set IT was sent
                // with, so a later page heals a set that grew after page 1.
                if (page.facets) setFacetState({ facets: page.facets, key: requestKey });
                setEndCursor(page.pageInfo.endCursor ?? null);
                setHasNextPage(page.pageInfo.hasNextPage);
                setError(false);
            } catch (err) {
                if (generationRef.current !== generation) return;
                logger.captureException(err, {
                    tags: { hook: 'useRelatedPagination', method: 'fetchPage' },
                });
                // Stop paging rather than retry on every scroll tick. The list
                // is supplementary; a stuck spinner is worse than a short list.
                // `error` lets the screen say so and offer a retry, instead of
                // the section silently disappearing.
                setHasNextPage(false);
                setError(true);
            }
        },
        [articleId, stableClusterId, sortMode],
    );

    /** Drop everything and fetch page 1 again under a new generation. */
    const startFromTop = useCallback(() => {
        const generation = generationRef.current + 1;
        generationRef.current = generation;
        pagesLoadedRef.current = 0;
        setEntries([]);
        setFacetState(null);
        setEndCursor(null);
        setHasNextPage(false);
        setIsLoadingMore(false);
        setError(false);
        if (!articleId || !isConnectedRef.current) {
            setIsLoadingInitial(false);
            return;
        }
        setIsLoadingInitial(true);
        void fetchPage(null, generation).finally(() => {
            if (generationRef.current === generation) setIsLoadingInitial(false);
        });
    }, [articleId, fetchPage]);

    // First page, and the reset. Keyed on the article and the sort mode: a sort
    // change means the reader asked for a DIFFERENT set of rows at the top, so
    // carrying the accumulated pages over would show them the old ordering with
    // a new label.
    useEffect(() => {
        startFromTop();
    }, [startFromTop]);

    // Coming back online with nothing loaded: the screen opened offline, so page 1
    // never went out. Never refetch once pages are loaded.
    const wasConnectedRef = useRef(isConnected);
    useEffect(() => {
        const was = wasConnectedRef.current;
        wasConnectedRef.current = isConnected;
        if (was || !isConnected || pagesLoadedRef.current > 0) return;
        startFromTop();
        // startFromTop is deliberately not a dependency: this reacts to connectivity only.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isConnected]);

    // The exclusion set SETTLING. The suggestion route computes its local
    // siblings only after interactions settle, so page 1 goes out with an empty
    // exclusion set and can carry rows the route also renders itself. When the
    // set goes from empty to non-empty, fetch page 1 again with it. Keyed on the
    // sorted id list so a new array with the same ids is not a change; only the
    // empty to non-empty transition counts; and never once the reader has
    // loaded a second page, because that would yank the list out from under
    // them. The caller's dedupe stays as the safety net for that case.
    const excludeKey = relatedExcludeKey(excludeIds);
    const lastExcludeKeyRef = useRef(excludeKey);
    useEffect(() => {
        const previous = lastExcludeKeyRef.current;
        lastExcludeKeyRef.current = excludeKey;
        if (previous !== '' || excludeKey === '') return;
        if (pagesLoadedRef.current > 1) return;
        startFromTop();
        // startFromTop is deliberately not a dependency: this reacts to the
        // exclusion set only.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [excludeKey]);

    const loadMore = useCallback(() => {
        if (!hasNextPage || isLoadingMore || isLoadingInitial || !endCursor) return;
        const generation = generationRef.current;
        setIsLoadingMore(true);
        void fetchPage(endCursor, generation).finally(() => {
            if (generationRef.current === generation) setIsLoadingMore(false);
        });
    }, [hasNextPage, isLoadingMore, isLoadingInitial, endCursor, fetchPage]);

    /** After a failure: page 1 again if nothing is on screen, else the page
     *  that failed. */
    const retry = useCallback(() => {
        if (entries.length === 0 || !endCursor) {
            startFromTop();
            return;
        }
        const generation = generationRef.current;
        setError(false);
        setIsLoadingMore(true);
        void fetchPage(endCursor, generation).finally(() => {
            if (generationRef.current === generation) setIsLoadingMore(false);
        });
    }, [entries.length, endCursor, startFromTop, fetchPage]);

    return {
        entries,
        isLoadingInitial,
        isLoadingMore,
        hasNextPage,
        loadMore,
        error,
        retry,
        facets: facetState?.facets ?? null,
        facetsExcludeKey: facetState?.key ?? '',
    };
}

/** The exclusion set as a comparable key ('' when empty). */
export function relatedExcludeKey(ids: readonly string[] | undefined): string {
    return ids && ids.length > 0 ? [...ids].sort().join(' ') : '';
}

/** `prev` followed by the rows of `next` whose `_id` is not already present. */
function dedupeById(prev: ArticleSummary[], next: ArticleSummary[]): ArticleSummary[] {
    const seen = new Set(prev.map((a) => a._id));
    const out = prev.slice();
    for (const a of next) {
        if (seen.has(a._id)) continue;
        seen.add(a._id);
        out.push(a);
    }
    return out;
}
