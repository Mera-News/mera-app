import * as coldstartTimeline from '@/lib/diagnostics/coldstart-timeline';
import {
  FEED_SYNC_TASK,
  useFeedSyncRefresh,
  useFeedSyncRunning,
  useIsFeedProcessing,
} from '@/components/custom/FeedSyncIndicator';
import { pickScoringProgress } from '@/components/custom/for-you/status-ink';
import {
  foldReadinessWakeAt,
  nextFoldReadiness,
  startFoldReadiness,
  type FoldObservation,
} from './fold-readiness';
import { buildReadSnapshot } from '@/lib/feed-ordering/read-snapshot';
import { useNetworkStore } from '@/lib/stores/network-store';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { useHasFacts, useStoriesFollowed } from '@/components/custom/feed/use-has-facts';
import { useFeedModeAnnouncement } from '@/components/custom/for-you/use-feed-mode-announcement';
import type { PageHeaderBinding } from '@/components/custom/nav/types';
import { useFeedIssue } from '@/components/custom/for-you/use-stats-card-lead';
import { useFeedStatusMode } from '@/lib/hooks/use-feed-status-mode';
import {
  displayedSuggestionOf,
  newFeedRowSession,
  type FeedRowSession,
} from '@/components/custom/feed/feed-row-display';
import { useSessionGeoLanguageContext, withLiveMutes } from '@/components/custom/feed/use-session-geo-context';
import { useFeedWarmup } from '@/components/custom/feed/use-feed-warmup';
import { useVisibleIndex, type SeenBand } from './use-visible-index';
import { useFeedFunnelLog } from './use-feed-funnel-log';
import {
  countUnviewed,
  EMPTY_PIN,
  arrivalFloor,
  extendPin,
  layoutFeed,
  type FeedLayout,
  type FeedPin,
  isLowStory,
  arrivedAtOf,
  deriveLastLeftAt,
  isNewCard,
  type FeedEntry,
} from './feed-entries';
import {
  FEED_SHOW_LABEL_KEY,
  setFeedShowCounts,
  useFeedAlgo,
  useFeedMinimap,
  useFeedShow,
} from './feed-view-prefs';
import {
  feedShowCounts,
  newestFirst,
  foldNotReadTail,
  newNotReadTailSession,
  showsNotReadDivider,
  type NotReadTailSession,
} from './not-read-tail';
import { setNotReadWaiting } from '@/components/custom/for-you/feed-status-card';
import { isDiscardedVisible, isNotRead } from '@/lib/feed-ordering/pending-visibility';
import { FEED_WINDOW_MS } from '@/lib/stores/fact-rows-selector';
import { formatCount } from '@/lib/algorithms/format-count';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useReadHeld } from '@/components/custom/cards/use-read-held';
import { noteHeldLineKey, notReadLineKey } from '@/components/custom/cards/not-read-line';
import { limitUnlockTime } from '@/components/custom/cards/reset-time';
import {
  useFeedbackSheet,
  type VerdictStoreAdapter,
} from './use-feedback-sheet';
import { useIsFocused } from 'expo-router';
import { useFeedBootstrap } from '@/lib/hooks/use-feed-bootstrap';
import { useMarkSuggestionOpened, useOpenSuggestion } from '@/lib/hooks/use-open-suggestion';
import { usePageScrollTarget } from '@/components/custom/nav/page-scroll';
import { PAGE_CONTENT_GAP } from '@/components/custom/nav/page-registry';
import { useAnchorPastHeader } from '@/components/custom/feed/use-anchor-past-header';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import {
  buildFeedList,
  resolveExistingOrderId,
  stableClusterIdOf,
  type FeedListItem,
} from '@/lib/stores/feed-list-selector';
import {
  useFeedOrderStore,
  type CardStateRecord,
} from '@/lib/stores/feed-order-store';
import { useForYouStore, useForYouSuggestionsHydrated, type ForYouSuggestion } from '@/lib/stores/for-you-store';
import { useDatabaseReady } from '@/lib/stores/database-store';
import { useOpenedStoriesStore } from '@/lib/stores/opened-stories-store';
import { isMutedPublication } from '@/lib/feed-ordering/publication-tags';
import { useUserGeoLanguageContext } from '@/lib/user-context/user-geo-language-context';
import { useMotionAllowed } from '@/lib/motion-gate';
import {
  useForYouAsyncJobProcessedCount,
  useForYouAsyncJobTotalCount,
  useForYouBatchProgress,
  useForYouLastProcessingRunFinishedAt,
  useForYouSuggestions,
} from '@/lib/stores/selectors';
import { notifyScrollTick } from '@/lib/visibility-tick';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, AppState, findNodeHandle, useWindowDimensions } from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedScrollHandler,
  useComposedEventHandler,
  useSharedValue,
} from 'react-native-reanimated';

// "New" cards (FinalFeed #10-11): arrived on this phone after the reader last
// left the Feed list, and not seen yet. Memory only, kept across a remount (a
// view switch, a session reset): stamped when the list stops being active,
// and derived from the newest seen-mark the first time (feed-entries).
let lastLeftAtMs: number | null = null;
/** "New stories below" is announced once per app session. */
let announcedNewBelow = false;
/** How long an id stays eligible after its commit. Comfortably past the last
 *  staggered start, and short enough that scrolling back to a row minutes later
 *  never re-animates it. */
const ARRIVAL_ELIGIBLE_MS = 600;

/** How long the app must be BACKGROUNDED before coming back counts as a new
 *  reading session (re-freeze the partition, drop the pinned prefix, return to
 *  the top). Protects a mid-read user: glancing at a notification, taking a
 *  call, or checking another app for a moment must not reshuffle the list and
 *  throw away where they were. Duration is the ONLY condition — deliberately not
 *  also gated on "new content arrived". */
const SESSION_RESUME_AFTER_MS = 5 * 60 * 1000;

/** The most often a list nobody is looking at re-sorts. */
const RESORT_DELAY_MS = 1000;

// Module-constant empty exclusion set: candidates keep opened items (they back
// frozen rows for refresh + hydrate survival). Opened-exclusion happens only
// for NEW ids inside `ingest`.
const EMPTY_SET: Set<string> = new Set();
const NO_ROWS: readonly FeedListItem[] = [];
const NO_IDS: ReadonlySet<string> = new Set();
// Every fetched article Mera has not read is listed (owner), not only those it tried and failed on.
const SHOW_EVERY_NOT_READ = () => true;

/**
 * How many withheld stories the next session's ingest would add as new cards.
 * PAIRED EDIT with `feed-order-store.ingest`: an exact id, then a stored row's
 * identity (stable cluster id, member ids, each row claimed once), then the
 * opened article; only what passes all three is new.
 */
function countWithheldArrivals(
  scored: readonly FeedListItem[],
  withheld: ReadonlySet<string>,
  order: readonly string[],
  itemsById: Readonly<Record<string, FeedListItem>>,
  openedArticleIds: ReadonlySet<string>,
): number {
  const inOrder = new Set(order);
  const claimed = new Set(scored.filter((c) => inOrder.has(c.id)).map((c) => c.id));
  const identityToOrderId = new Map<string, string>();
  for (const id of order) {
    const row = itemsById[id];
    if (!row || claimed.has(id)) continue;
    const scid = stableClusterIdOf(row);
    if (scid) identityToOrderId.set(scid, id);
    for (const mid of row.memberIds ?? []) identityToOrderId.set(mid, id);
  }
  const counted = new Set<string>();
  for (const c of scored) {
    if (inOrder.has(c.id)) continue;
    const oldId = resolveExistingOrderId(c, identityToOrderId);
    if (oldId && !claimed.has(oldId)) {
      claimed.add(oldId);
      continue;
    }
    if (c.suggestion.articleId && openedArticleIds.has(c.suggestion.articleId)) continue;
    if (withheld.has(c.id)) counted.add(c.id);
  }
  return counted.size;
}

export function useFeedScreen({ isFocused, header }: { readonly isFocused: boolean; readonly header: PageHeaderBinding }) {
  const { t } = useTranslation();
  const listEndClearance = useListEndClearance();

  const { isLoading, errorMessage } = useFeedBootstrap(useIsFocused());

  // Reduce Motion, or the app's own "Static background", which already defaults
  // ON below 6 GB of RAM. Either one means an arriving card simply appears:
  // instant, no stagger, nothing to wait through. Same pair the processing
  // area and the tutorial heroes read.
  const arrivalMotion = useMotionAllowed();

  // The tab's collapsing header (TabPages): this list drives it while active.
  const { scrollHandler, headerHeight, reveal, hidden: headerHidden } = header;

  // ── Live inputs ──
  const suggestions = useForYouSuggestions();
  const suggestionsHydrated = useForYouSuggestionsHydrated();

  // The user's geo/language context (home/other countries + app language) —
  // makes representative election tier-aware. Null while loading/on failure,
  // which `buildFeedList` treats as the legacy geo/language-blind pick.
  // Frozen per reading session (see use-session-geo-context): a publication
  // preference written from a card's ••• sheet must not regroup and re-sort
  // the stories under the reader. `sessionEpoch` is bumped by `resetSession`.
  // Not preferred stays live: the card goes at the tap and Undo brings it back.
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const liveGeoLanguageCtx = useUserGeoLanguageContext();
  const heldGeoLanguageCtx = useSessionGeoLanguageContext(liveGeoLanguageCtx, sessionEpoch);
  const userGeoLanguageCtx = useMemo(
    () => withLiveMutes(heldGeoLanguageCtx, liveGeoLanguageCtx),
    [heldGeoLanguageCtx, liveGeoLanguageCtx],
  );

  // ONE subscription for "a run is really downloading, grouping and scoring"
  // (`isFeedProcessing`, NEVER `statusMode === 'processing'`, which also goes
  // true for every five-minute poll that finds nothing).
  const narrating = useIsFeedProcessing();
  const statusMode = useFeedStatusMode();
  // The screen announces entering the capped or error state (see the hook).
  useFeedModeAnnouncement(statusMode);
  // The end of a sync is said once, never as a live region (the header
  // narration that used to carry it is gone with the header).
  const wasNarrating = useRef(narrating);
  useEffect(() => {
    if (wasNarrating.current && !narrating && isFocused) {
      AccessibilityInfo.announceForAccessibility(t('feedStatus.syncDoneA11y'));
    }
    wasNarrating.current = narrating;
  }, [narrating, isFocused, t]);

  // Candidates keep opened items in (they back frozen rows + survive hydrate) —
  // no exclusion here; opened-filtering happens only for NEW ids in ingest.
  //
  // The Feed also admits scored rows whose note is still being written
  // (`includeReasonPending`): articles whose relevance arrived in the
  // background are readable at once, and the card says "Writing a note".
  // And rows Mera has not read (`includeUnscored`): every article reaches the
  // Feed. Those never enter the order store; they are the session's not-read
  // tail (not-read-tail.ts), after every scored card.
  //
  // The read state goes in for the 7-day keep of unread High rows (read at
  // build time, no subscription, so a seen-mark never rebuilds the list). It is
  // rebuilt once both stores have loaded: built before, every viewed High would
  // read unread.
  const orderHydrated = useFeedOrderStore((s) => s.hydrated);
  const purgedGone = useFeedOrderStore((s) => s.purgedGone);
  const openedHydrated = useOpenedStoriesStore((s) => s.hydrated);
  // The reader's Feed algorithm (For you > Profile): automatic insert,
  // or new picks held behind the pill. A change starts a new session (below).
  const algo = useFeedAlgo();
  // One read snapshot for the Feed's list and its Discarded section, so the two agree.
  const readSnap = useMemo(
    () => buildReadSnapshot(useFeedOrderStore.getState().cardStates, useOpenedStoriesStore.getState().ids, suggestions),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [suggestions, orderHydrated, openedHydrated],
  );
  const allCandidates = useMemo(
    () =>
      buildFeedList(suggestions, EMPTY_SET, Date.now(), userGeoLanguageCtx, {
        includeReasonPending: true,
        includeUnscored: true,
        read: readSnap,
      }),
    [suggestions, userGeoLanguageCtx, readSnap],
  );
  const allCandidatesRef = useRef(allCandidates);
  allCandidatesRef.current = allCandidates;
  // The not-read tail, frozen per reading session (replaced in resetSession,
  // which bumps `sessionEpoch`). Folding mutates the session, idempotently.
  const tailSessionRef = useRef<NotReadTailSession>(newNotReadTailSession());
  const folded = useMemo(
    () => {
      const fold = foldNotReadTail(tailSessionRef.current, allCandidates, undefined, SHOW_EVERY_NOT_READ);
      // The tail keeps a row that left the pool, so a hide has to reach it here.
      return { ...fold, tail: fold.tail.filter((it) => !isMutedPublication(it.suggestion.publication_name, userGeoLanguageCtx)) };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allCandidates, sessionEpoch],
  );
  // The stories Mera discarded, never in the order store: the collapsed
  // Discarded section at the end of All, the only place they show. Grouping
  // the below-gate pool (the largest) costs ~10x the main list, so it runs
  // only under All; null otherwise.
  const show = useFeedShow();
  const wantDiscarded = show === 'all';
  // shortcut: discarded grouping runs on every rebuild under All, ~9 ms at 1.7k rows; build it once in buildFeedList's attachToGroups pass if it shows on a device
  const discarded = useMemo(() => {
    if (!wantDiscarded) return null;
    // The client's buildDiscardedStories, plus the read snapshot the Feed's own list is built with.
    const rows = buildFeedList(suggestions, EMPTY_SET, Date.now(), userGeoLanguageCtx, { onlyDiscarded: true, read: readSnap }).sort(
      newestFirst,
    );
    return { rows, total: rows.length };
  }, [wantDiscarded, suggestions, userGeoLanguageCtx, readSnap]);
  // Under All, a not-read story leaves the list once every one of its articles is one Mera read
  // and discarded, or a copy attached behind another card. Nothing else moves it: an opened, held,
  // aged or excluded row stays where it is, as the tail always kept it. FeedScreen holds a leaving
  // story a second, flies it down and calls `onLeaveGone`; it is then off the tail and counts in
  // Discarded, for as long as it would still leave (a row read again as relevant comes back).
  const [goneTail, setGoneTail] = useState<{ epoch: number; ids: ReadonlySet<string> }>({ epoch: 0, ids: NO_IDS });
  const gone = goneTail.epoch === sessionEpoch ? goneTail.ids : NO_IDS;
  const onLeaveGone = useCallback(
    (id: string) =>
      setGoneTail((g) => {
        const cur = g.epoch === sessionEpoch ? g.ids : NO_IDS;
        return cur.has(id) ? g : { epoch: sessionEpoch, ids: new Set(cur).add(id) };
      }),
    [sessionEpoch],
  );
  const departing = useMemo(() => {
    if (show !== 'all') return NO_IDS;
    const byArticle = new Map(suggestions.map((s) => [s.articleId, s]));
    const attached = new Set(allCandidates.flatMap((c) => c.memberIds.slice(c.memberIds.length - (c.attachedCount ?? 0))));
    const cutoff = Date.now() - FEED_WINDOW_MS;
    const departs = (m: string) => {
      const row = byArticle.get(m);
      return attached.has(m) || (!!row && isDiscardedVisible(row, cutoff));
    };
    const out = new Set<string>();
    for (const it of folded.tail) if (it.memberIds.every(departs)) out.add(it.id);
    return out.size > 0 ? out : NO_IDS;
  }, [show, suggestions, allCandidates, folded]);
  const tail = useMemo(() => {
    const rows = gone.size > 0 ? folded.tail.filter((it) => !(gone.has(it.id) && departing.has(it.id))) : folded.tail;
    if (purgedGone.size === 0) return rows;
    // The tail keeps a row that left the pool, so a purge has to reach it here.
    const stored = new Set(suggestions.map((s) => s.articleId));
    return rows.filter((it) => !it.memberIds.every((m) => purgedGone.has(m) && !stored.has(m)));
  }, [folded, gone, departing, purgedGone, suggestions]);
  const leavingIds = useMemo(() => {
    const out = new Set([...departing].filter((id) => !gone.has(id)));
    return out.size > 0 ? out : NO_IDS;
  }, [departing, gone]);
  // The Discarded section is closed at the start of every session (a Show switch is one).
  const [discardedOpenEpoch, setDiscardedOpenEpoch] = useState<number | null>(null);
  const discardedOpen = discardedOpenEpoch === sessionEpoch;
  const toggleDiscarded = useCallback(
    () => setDiscardedOpenEpoch((e) => (e === sessionEpoch ? null : sessionEpoch)),
    [sessionEpoch],
  );
  // What the order store sees: scored stories only, minus the ones the tail
  // holds this session (a story never shows twice).
  const candidates = useMemo(
    () => allCandidates.filter((c) => !isNotRead(c.suggestion) && !folded.withheld.has(c.id)),
    [allCandidates, folded],
  );
  // Live rows by suggestion id, for `resolveFeedRowDisplay` (see FeedRow).
  const liveById = useMemo(() => new Map(suggestions.map((s) => [s._id, s])), [suggestions]);

  // Per-session row display state: each row's frozen representative and
  // whether it has been pending (feed-row-display.ts). Replaced wholesale in
  // `resetSession`.
  const rowSessionRef = useRef<FeedRowSession>(newFeedRowSession());
  const candidatesRef = useRef(candidates);
  candidatesRef.current = candidates;

  // ── Persisted order store (reactive) ──
  const order = useFeedOrderStore((s) => s.order);
  const itemsById = useFeedOrderStore((s) => s.itemsById);

  // ── Pinned prefix (the static region) ──
  // `pinnedIds` is the exact rendered prefix the user has already read past,
  // top-to-bottom. New arrivals are never in it, so they can only render below
  // it — that is what makes the store's `unshift` un-observable above the
  // reader, and why the feed no longer opens mid-list.
  //
  // SESSION-ONLY, deliberately not persisted: it resets on a session resume, and
  // a cold launch IS a resume, so a persisted value would be discarded on the
  // very next read. Persisting would buy nothing and add a corrupt-blob surface.
  // `closed` (see FeedPin) withholds new picks for the rest of the session once
  // one could only land above rows on screen.
  const [pin, setPin] = useState<FeedPin>(EMPTY_PIN);
  const pinnedIds = pin.ids;
  // Live mirror of the rendered STORY order for the viewability tracker. Created
  // once (stable identity) because the tracker's callbacks are frozen at mount.
  const renderedIdsRef = useRef<readonly string[]>([]);
  // Live mirror of the rendered story rows (the new-below scan).
  const listDataRef = useRef<FeedListItem[]>([]);
  // The last layout, so the ingest effect can extend the pin from the
  // PRE-ingest list without depending on it (which would re-run the effect
  // on every re-sort). The pin extends over the rendered above-fold picks
  // only, so a not-read or folded card can never be pinned above a pick.
  const layoutRef = useRef<FeedLayout | null>(null);
  // Whether that layout was built from a SEEDED partition snapshot, after the
  // session's own first ingest. On a cold launch the ingest effect runs in the
  // same flush as the seed, against a layout built from the empty snapshot
  // (every row unseen): pinning from it froze last session's seen rows on top
  // for the whole first session. And a refresh pinned the old list before the
  // stories already on the phone could join it, so they landed under the pin.
  const layoutSeededRef = useRef(false);
  /** `extendPin` against the last layout. */
  const extendPinFromLayout = useCallback(
    (prev: FeedPin, deepestSeenId: string | null, floor: number): FeedPin => {
      const l = layoutRef.current;
      if (!l || !layoutSeededRef.current) return prev;
      return extendPin(prev, l.above, deepestSeenId, floor, l.renderedAfterPicks);
    },
    [],
  );

  // ── Freeze boundary + skip dwell (viewability → refs only; no store/DB
  //    writes mid-scroll). `FeedRow` subscribes to the opened set per row for
  //    its own eye indicator, so the screen deliberately does NOT — that used
  //    to re-render the entire list on every markOpened. ──
  // ux2 B2: a card is SEEN only while its bottom edge sits in this band (the
  // header's bottom edge .. the window height minus the tab bar clearance).
  // Read at tick time, so the collapsing header's live position counts.
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const seenBandRef = useRef<() => SeenBand | null>(() => null);
  seenBandRef.current = () =>
    isFocused && AppState.currentState !== 'background'
      ? {
          top: headerHeight * (1 - headerHidden.value),
          // The list ends above the Mera button; a card under it is not read.
          bottom: windowHeight - listEndClearance,
          left: 0,
          right: windowWidth,
        }
      : null;
  // Whether any row was in front of the reader this session. Until then nobody
  // has a place in the list, so it re-sorts freely behind another page.
  const readerSawRef = useRef(false);
  // Whether they did something with a card this session: opened, saved, answered feedback, asked
  // Mera, or used its other actions. Its own flag: the store's card state counts dwell too, and
  // has none for a story Mera has not read yet.
  const readerActedRef = useRef(false);
  // ── New cards (FinalFeed #10-11) ──
  // `newSince` is this visit's `lastLeftAt`: fixed while the list is active,
  // so a card stays new until it is seen. Stamped on leaving (blur, unmount).
  const [newSince, setNewSince] = useState<number | null>(null);
  useEffect(() => {
    if (!isFocused || !orderHydrated) return;
    if (lastLeftAtMs === null) {
      lastLeftAtMs = deriveLastLeftAt(useFeedOrderStore.getState().cardStates, Date.now());
    }
    setNewSince(lastLeftAtMs);
    return () => {
      lastLeftAtMs = Date.now();
    };
  }, [isFocused, orderHydrated]);
  const newSinceRef = useRef(newSince);
  newSinceRef.current = newSince;

  // Is any new card still BELOW the screen? Re-read when the on-screen rows
  // change and when the list changes; the boolean is set only when it flips.
  // A card below the screen cannot become seen, so the store is read, not
  // subscribed (a seen-mark flush must not re-render the whole screen).
  const [newBelow, setNewBelow] = useState(false);
  // High and Medium stories this session brought that render below an unread row
  // they belong above (Low, or not read by Mera yet) and were never shown: rows
  // on screen never move, so the pill offers them. A row the reader has read is
  // skipped: what follows it is the next thing they meet.
  const [buried, setBuried] = useState(0);
  const onScreenIdsRef = useRef<ReadonlySet<string>>(new Set());
  const recomputeNewBelowRef = useRef(() => {});
  recomputeNewBelowRef.current = () => {
    const since = newSinceRef.current;
    const rows = listDataRef.current;
    const ids = renderedIdsRef.current;
    let deepest = -1;
    for (const id of onScreenIdsRef.current) deepest = Math.max(deepest, ids.indexOf(id));
    const { cardStates } = useFeedOrderStore.getState();
    const opened = useOpenedStoriesStore.getState().articleIds;
    const isSeen = (it: FeedListItem) =>
      !!cardStates[it.id] || (!!it.suggestion.articleId && opened.has(it.suggestion.articleId));
    // `item.suggestion`, not the session-frozen display row: resolving a
    // row that has not rendered yet would freeze its representative early.
    const found =
      since !== null && rows.slice(deepest + 1).some((it) => isNewCard(arrivedAtOf(it.suggestion), isSeen(it), since));
    setNewBelow((prev) => (prev === found ? prev : found));

    // A refresh takes a read story out of the Unread view, so nothing is offered there.
    const shown = (it: FeedListItem) => displayedSuggestionOf(it, liveById, rowSessionRef.current);
    const isTop = (it: FeedListItem) => !isNotRead(shown(it)) && !isLowStory(shown(it));
    const unread = rows.filter((it) => !isSeen(it));
    const firstBelow = show === 'unread' ? -1 : unread.findIndex((it) => !isTop(it));
    setBuried(
      firstBelow < 0
        ? 0
        : unread
            .slice(firstBelow)
            .filter((it) => isTop(it) && !sessionStartTopIdsRef.current.has(it.id) && !shownIdsRef.current.has(it.id))
            .length,
    );
  };
  // A story read a moment after it left the screen leaves the count too.
  useEffect(() => useFeedOrderStore.subscribe(() => recomputeNewBelowRef.current()), []);
  // The minimap's frame: the index range on screen, as shared values.
  const minimapFirst = useSharedValue(0);
  const minimapLast = useSharedValue(0);
  const onScreenChangedRef = useRef((ids: ReadonlySet<string>) => {
    onScreenIdsRef.current = ids;
    if (ids.size > 0 && seenBandRef.current()) readerSawRef.current = true;
    recomputeNewBelowRef.current();
    const order = renderedIdsRef.current;
    let lo = Infinity;
    let hi = -1;
    for (const id of ids) {
      const i = order.indexOf(id);
      if (i < 0) continue;
      lo = Math.min(lo, i);
      hi = Math.max(hi, i);
    }
    if (hi >= 0) {
      minimapFirst.value = lo;
      minimapLast.value = hi;
    }
  });

  const { viewabilityConfigCallbackPairs, flushSkips, deepestSeenIdRef, shownIdsRef, resetDeepestSeen, lookChanged, registerRow, rowNode } =
    useVisibleIndex(renderedIdsRef, seenBandRef, onScreenChangedRef);

  // A story that starts leaving off screen goes at once: nobody would see it hold or fly.
  const startedLeavingRef = useRef<ReadonlySet<string>>(NO_IDS);
  useEffect(() => {
    const before = startedLeavingRef.current;
    startedLeavingRef.current = leavingIds;
    for (const id of leavingIds) if (!before.has(id) && !onScreenIdsRef.current.has(id)) onLeaveGone(id);
  }, [leavingIds, onLeaveGone]);

  // The list ref forwards to the underlying FlatList, so the re-tap's
  // scroll-to-top and the refresh reset can reach it. The raw offset mirror
  // lets the re-tap tell "scrolled" from "at the top" without a re-render.
  const listRef = useRef<Animated.FlatList<FeedEntry>>(null);
  const lastOffsetShared = useSharedValue(0);

  // Hydrate the persisted order ONCE, when the DB is ready. Evicts persisted ids
  // with no live backing item; restores survivors in their persisted order.
  const dbReady = useDatabaseReady();
  const didHydrate = useRef(false);
  useEffect(() => {
    if (!dbReady || didHydrate.current) return;
    didHydrate.current = true;
    void useFeedOrderStore.getState().hydrate(candidatesRef.current);
  }, [dbReady]);

  // ── Sort snapshot ──
  // The unviewed/viewed input to the sort is a SNAPSHOT of card state, never the
  // live store. Marking a card viewed-by-dwell mid-scroll would otherwise sink it
  // while the user is looking at it, closing the list up behind it — and that
  // fires on every scroll-stop. The snapshot refreshes at exactly two moments:
  // first hydrate, and pull-to-refresh (which also resets the scroll to the top).
  const [partitionSnapshot, setPartitionSnapshot] = useState<{
    cardStates: Record<string, CardStateRecord>;
    openedArticleIds: Set<string>;
    /** Clock the staleness demotion is evaluated against, frozen with the rest
     *  of the snapshot. Without this the sort would re-rank on every render as
     *  wall-clock crossed a bucket edge — the same drift `FeedListItem.score` is
     *  frozen at build time to avoid. */
    at: number;
    /** False until both stores hydrated and the snapshot was taken from them. */
    seeded: boolean;
  }>(() => ({ cardStates: {}, openedArticleIds: new Set(), at: Date.now(), seeded: false }));

  const refreshPartitionSnapshot = useCallback(() => {
    setPartitionSnapshot({
      cardStates: useFeedOrderStore.getState().cardStates,
      openedArticleIds: useOpenedStoriesStore.getState().articleIds,
      at: Date.now(),
      seeded: true,
    });
  }, []);

  // ── First-run readiness ──
  // With automatic insert off, new picks are held once the session's first
  // run is done (fold-readiness.ts). Latched; a reset (refresh, a long background)
  // starts it again, a Show switch does not (no sync follows one).
  const lastProcessingRunFinishedAt = useForYouLastProcessingRunFinishedAt();
  const syncRunning = useFeedSyncRunning();
  const scoring =
    pickScoringProgress(useForYouBatchProgress(), useForYouAsyncJobProcessedCount(), useForYouAsyncJobTotalCount()) !==
    null;
  const offline = useNetworkStore((s) => !s.isConnected);
  const syncLastRun = useSchedulerStore((s) => s.taskLastRun[FEED_SYNC_TASK] ?? null);
  const [foldReadiness, setFoldReadiness] = useState(() => startFoldReadiness(Date.now()));
  // A sync seen running this session that has stopped counts as run, failed
  // ones included (a failure stamps no last-run time).
  const syncSeenRef = useRef(false);
  if (syncRunning) syncSeenRef.current = true;
  const syncRan =
    (syncSeenRef.current && !syncRunning) || (syncLastRun !== null && syncLastRun > foldReadiness.sessionStart);
  const [foldWake, setFoldWake] = useState(0);
  useEffect(() => {
    const obs: FoldObservation = {
      now: Date.now(),
      lastRunFinishedAt: lastProcessingRunFinishedAt,
      busy: syncRunning || narrating,
      scoring,
      syncRan,
      offline,
    };
    const next = nextFoldReadiness(foldReadiness, obs);
    if (
      next.ready !== foldReadiness.ready ||
      next.scoringStarted !== foldReadiness.scoringStarted ||
      next.idleSince !== foldReadiness.idleSince
    ) {
      setFoldReadiness(next);
      return;
    }
    // One timer for the idle rule, never a poll.
    const wakeAt = foldReadinessWakeAt(next, obs);
    if (wakeAt === null) return;
    const timer = setTimeout(() => setFoldWake((n) => n + 1), Math.max(0, wakeAt - obs.now));
    return () => clearTimeout(timer);
  }, [foldReadiness, foldWake, lastProcessingRunFinishedAt, syncRunning, narrating, scoring, syncRan, offline]);

  /**
   * Start a NEW reading session: re-freeze the partition AND drop the pinned
   * prefix + its anchor, so the whole list is free to re-sort and new arrivals
   * may land anywhere — including the top.
   *
   * These three must move together. The pin is the rendered prefix OF the
   * partition; re-sorting without clearing it would leave rows pinned by their
   * old positions, and clearing it without re-sorting would un-pin rows for no
   * reason. One function, so the two can never drift apart.
   */
  const resetSession = useCallback((restartFold = true) => {
    // Re-elect representatives and forget "was pending": the list returns to
    // the top on every reset, so nothing changes under a reader.
    rowSessionRef.current = newFeedRowSession();
    // The not-read tail's membership is per session too: rows Mera read rise
    // into their bands, and rows that left the pool drop out, here.
    tailSessionRef.current = newNotReadTailSession();
    // An extend queued before the next render would pin the old order.
    layoutSeededRef.current = false;
    readerActedRef.current = false;
    setSessionEpoch((e) => e + 1);
    refreshPartitionSnapshot();
    setPin(EMPTY_PIN);
    resetDeepestSeen();
    // The session boundary is the one moment a row may leave the order (the
    // list returns to the top): a row whose story merged into another or aged
    // out goes. Scored candidates only, the tail never enters the order.
    useFeedOrderStore.getState().prune(allCandidatesRef.current.filter((c) => !isNotRead(c.suggestion)));
    if (restartFold) {
      syncSeenRef.current = false;
      setFoldReadiness(startFoldReadiness(Date.now()));
    }
  }, [refreshPartitionSnapshot, resetDeepestSeen]);

  // A list no reader has a place in re-sorts for stories that changed meanwhile, at the top. A sync
  // brings them in batches and nobody is looking, so at most once in RESORT_DELAY_MS, and at once
  // when the reader arrives: before the first paint of the page, before their look is noted. In the
  // background it never waits: the system stops the timers there, so the re-sort would land after
  // the return, moving rows in view.
  const pendingScrollResetRef = useRef(false);
  const resortTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushResort = useCallback(() => {
    if (resortTimerRef.current === null) return;
    clearTimeout(resortTimerRef.current);
    resortTimerRef.current = null;
    pendingScrollResetRef.current = true;
    resetSession(false);
  }, [resetSession]);
  const scheduleResort = useCallback(() => {
    if (!useFeedOrderStore.getState().hydrated || !useOpenedStoriesStore.getState().hydrated) return;
    resortTimerRef.current ??= setTimeout(flushResort, RESORT_DELAY_MS);
    if (AppState.currentState === 'background') flushResort();
  }, [flushResort]);
  useLayoutEffect(() => {
    if (isFocused) flushResort();
  }, [isFocused, flushResort]);
  useEffect(() => () => clearTimeout(resortTimerRef.current ?? undefined), []);
  // Leaving while the first run is still filling the list: looking at the top holds nothing, however
  // long (a card dwelt on keeps its read mark and sorts as read). A reader who scrolled or did
  // something with a card keeps their place.
  const releaseLookRef = useRef(() => {});
  releaseLookRef.current = () => {
    if (useForYouStore.getState().lastProcessingRunFinishedAt !== null || lastOffsetShared.value > 0 || readerActedRef.current) return;
    readerSawRef.current = false;
    scheduleResort();
  };

  // Seed once BOTH stores are hydrated — deliberately not inside `hydrate`,
  // which resolves before the opened store has loaded. Seeding there would
  // snapshot an empty `articleIds` and leave every previously-opened card in the
  // unviewed block for the whole first session, until the first pull-to-refresh.
  const didSeedSnapshot = useRef(false);
  useEffect(() => {
    if (!orderHydrated || !openedHydrated || didSeedSnapshot.current) return;
    didSeedSnapshot.current = true;
    refreshPartitionSnapshot();
  }, [orderHydrated, openedHydrated, refreshPartitionSnapshot]);

  // Flush buffered dwell marks when the user leaves the tab. FLUSH ONLY — it
  // must NOT re-sort. Opening a card pushes the detail screen, which blurs this
  // tab, so re-sorting here meant every article you read had already sunk by the
  // time you came back: you tapped a card and returned to find it gone from
  // where you were. That is the precise behaviour this redesign exists to remove.
  const wasFocusedRef = useRef(isFocused);
  useEffect(() => {
    const was = wasFocusedRef.current;
    wasFocusedRef.current = isFocused;
    if (!isFocused && was) {
      flushSkips();
      releaseLookRef.current();
    }
    lookChanged();
  }, [isFocused, flushSkips, lookChanged]);

  // App background/foreground.
  //
  // Going to BACKGROUND: flush + persist, and stamp the moment. ('background'
  // only — iOS also fires 'inactive' for the app switcher, Control Centre and
  // permission dialogs, and none of those end a reading session.)
  //
  // Coming back to ACTIVE from background: if the app was away longer than
  // SESSION_RESUME_AFTER_MS, this is a NEW session — re-freeze the partition,
  // drop the pinned prefix, and return to the top. Below the threshold nothing
  // moves at all, which is the whole point of the gate: a re-sort with no scroll
  // compensation under a reader sitting mid-feed is the "where did my place go?"
  // jump, and it must cost a real absence, not a glance.
  //
  // The scroll reset deliberately goes through `pendingScrollResetRef` and the
  // post-commit effect below rather than calling `scrollToOffset` here — a
  // re-sort racing a scroll-to-top while anchoring is live is exactly how a
  // refresh from the top used to dump the user 1300–2000px down the feed.
  //
  // A COLD LAUNCH needs no special case and gets one for free: there is no
  // previous AppState and no recorded background stamp, so no gate is evaluated,
  // and both `pinnedIds` and `partitionSnapshot` start empty because neither is
  // persisted. It always re-partitions.
  const backgroundedAtRef = useRef<number | null>(null);
  const appStateRef = useRef<string | null | undefined>(AppState.currentState);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const prev = appStateRef.current;
      appStateRef.current = next;
      if (next === 'background') {
        backgroundedAtRef.current = Date.now();
        flushSkips();
        releaseLookRef.current();
        lookChanged();
        useFeedOrderStore.getState().flushPersist();
        return;
      }
      flushResort();
      lookChanged();
      if (next !== 'active' || prev !== 'background') return;
      const since = backgroundedAtRef.current;
      backgroundedAtRef.current = null;
      if (since === null || Date.now() - since < SESSION_RESUME_AFTER_MS) return;
      pendingScrollResetRef.current = true;
      resetSession();
    });
    return () => sub.remove();
  }, [flushSkips, flushResort, lookChanged, resetSession]);

  // Insert newly-Complete candidates while the tab is active, or while the list
  // has no reader yet, so it opens complete. They are still
  // PREPENDED into `order` (see feed-order-store) — that is deliberate and
  // unchanged: `order` position is only a TIE-BREAK within a relevance band, and
  // the pinned prefix below decides where a row may actually render. A fresh
  // arrival therefore lands at the top of its band INSIDE the dynamic region,
  // never above the reader. `articleIds`, not the union set — see
  // opened-stories-store.
  //
  // The pin is extended HERE, immediately before the insert, rather than from
  // the scroll path: the anchor is a ref written by the viewability callback
  // (free), and this is the moment the list is about to change anyway. So
  // `setPinnedIds` fires on ingest, never on scroll — this file must not do
  // state updates mid-scroll (see use-visible-index's header, the scroll-lag
  // fix).
  // True once ingest has run with local candidates in hand: part of the
  // warm-up signal (see use-feed-warmup), so an order that ingests to zero rows
  // resolves to the empty-state chain instead of a skeleton forever.
  const [ingestedCandidates, setIngestedCandidates] = useState(false);
  // The session whose own first ingest the store holds. A layout rendered with
  // this behind `sessionEpoch` predates that ingest (the stories the old tail
  // withheld land there), so the pin never closes from it.
  const [ingestedEpoch, setIngestedEpoch] = useState<number | null>(null);
  const ingestedEpochRef = useRef<number | null>(null);
  // The stored rows a session opened with, latched at its first ingest: the
  // screenful rule (holdFirstRunRef) weighs these, never its live arrivals.
  const sessionStartIdsRef = useRef<ReadonlySet<string>>(new Set());
  // Those among them the reader already had as High or Medium: never news to the pill.
  const sessionStartTopIdsRef = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if ((!isFocused && readerSawRef.current) || !orderHydrated || !openedHydrated) return;
    setPin((prev) =>
      extendPinFromLayout(prev, deepestSeenIdRef.current, arrivalFloor(renderedIdsRef.current, onScreenIdsRef.current)),
    );
    // Before the insert, so a pick arriving now is the first one held.
    holdFirstRunRef.current();
    useFeedOrderStore
      .getState()
      .ingest(candidates, useOpenedStoriesStore.getState().articleIds);
    if (candidates.length > 0) setIngestedCandidates(true);
    if (ingestedEpochRef.current !== sessionEpoch) {
      ingestedEpochRef.current = sessionEpoch;
      const { order: opened, itemsById: items } = useFeedOrderStore.getState();
      sessionStartIdsRef.current = new Set(opened);
      sessionStartTopIdsRef.current = new Set(opened.filter((id) => items[id] && !isLowStory(items[id].suggestion)));
      setIngestedEpoch(sessionEpoch);
    }
  }, [candidates, isFocused, orderHydrated, openedHydrated, deepestSeenIdRef, extendPinFromLayout, sessionEpoch]);

  // Cards whose stored articles a fact delete destroyed leave while the Feed is off screen, or as it
  // comes back, never under the reader's finger. Declared after the ingest above: run first, that
  // would lay the old candidates straight back.
  const purgePending = useFeedOrderStore((s) => s.purgedPending.size > 0);
  const shownRef = useRef(false);
  useEffect(() => {
    const arriving = isFocused && !shownRef.current;
    shownRef.current = isFocused;
    if (purgePending && orderHydrated && (!isFocused || arriving)) useFeedOrderStore.getState().dropPurged();
  }, [purgePending, orderHydrated, isFocused]);

  const data = useMemo(
    () => order.map((id) => itemsById[id]).filter((it): it is FeedListItem => !!it),
    [order, itemsById],
  );

  // Display list (feed-entries `layoutFeed`): the STATIC pinned prefix, then
  // the DYNAMIC region by tier, then priority x freshness, then the Show
  // filter. Every rendered row is a story.
  //
  // A Low card, and one still waiting for its note, sink below the others,
  // judged on the article the card SHOWS (its session-frozen
  // representative), not the store's: the store fronts a story with a member
  // that has a note, while the card keeps its first article. `liveById` is a
  // dep so a note landing re-sorts the row up into its band.
  const layout = useMemo(
    () =>
      layoutFeed({
        // A card keeps the article it first showed, which a re-election can
        // leave out of `item.suggestion`: the hide reads what the card shows.
        data: data.filter(
          (it) =>
            !isMutedPublication(displayedSuggestionOf(it, liveById, rowSessionRef.current).publication_name, userGeoLanguageCtx),
        ),
        cardStates: partitionSnapshot.cardStates,
        openedArticleIds: partitionSnapshot.openedArticleIds,
        nowMs: partitionSnapshot.at,
        shown: (it) => displayedSuggestionOf(it, liveById, rowSessionRef.current),
        ctx: userGeoLanguageCtx,
        pin,
        tail,
        show,
        // Discarded is never a Show option: its stories are the end section, outside the layout.
        discarded: NO_ROWS,
      }),
    [data, partitionSnapshot, pin, liveById, userGeoLanguageCtx, tail, show],
  );
  layoutRef.current = layout;
  layoutSeededRef.current = partitionSnapshot.seeded && ingestedEpoch === sessionEpoch;
  const { picks: picksCount } = layout;
  // No card before the partition snapshot is seeded: unseeded, every row reads unseen,
  // so the cards the reader opened would show and then fold away a moment later.
  const listData = useMemo(() => (partitionSnapshot.seeded ? layout.rows : []), [partitionSnapshot.seeded, layout.rows]);
  // Every scored story this session renders (held picks aside).
  const scoredRows = layout.above;

  // The Show menu's counts: what each option RENDERS (owner: always the exact
  // number). Never Discarded: it is not a Show option.
  useEffect(() => {
    const { discarded: _unoffered, ...withoutDiscarded } = feedShowCounts(scoredRows, tail, folded.overflow, NO_ROWS, 0);
    setFeedShowCounts(withoutDiscarded);
  }, [scoredRows, tail, folded]);
  useEffect(() => () => setFeedShowCounts(null), []);
  const allRowsCount = scoredRows.length + tail.length;
  // The collapsed section at the end of All: discarded stories not on the list, a leaving one
  // only once it has gone.
  const discardedSection = useMemo(() => {
    if (show !== 'all' || !discarded) return { rows: NO_ROWS, count: 0 };
    const listed = new Set(layout.rows.map((it) => it.id));
    // Every article a tail card holds or shows, leaving ones included: never listed twice.
    const onTail = new Set(
      tail.flatMap((it) => [...it.memberIds, displayedSuggestionOf(it, liveById, rowSessionRef.current).articleId]),
    );
    const rows = discarded.rows.filter((d) => !listed.has(d.id) && !d.memberIds.some((m) => onTail.has(m)));
    return { rows, count: rows.length };
  }, [show, discarded, layout.rows, tail, liveById]);
  // The divider says "below are articles Mera hasn't read yet": only while
  // one tail card still shows one (live rows, so a read lifts it at once).
  const liveDividerOn = useMemo(
    () => showsNotReadDivider(tail, (it) => displayedSuggestionOf(it, liveById, rowSessionRef.current)),
    [tail, liveById],
  );
  // Once shown, the Unread header stays for the session (its count goes live, to 0): dropping it
  // when the last unread card is read moved every card below it.
  const [dividerEpoch, setDividerEpoch] = useState(-1);
  if (liveDividerOn && dividerEpoch !== sessionEpoch) setDividerEpoch(sessionEpoch);
  const notReadDividerOn = liveDividerOn || dividerEpoch === sessionEpoch;
  listDataRef.current = listData;
  renderedIdsRef.current = useMemo(() => listData.map((it) => it.id), [listData]);

  // The reading hold, read ONCE for the whole list (no subscription per
  // card): pending notes say when they will be written while held, and not-read cards say
  // why Mera skipped them and when it reads again (owner). Undefined when
  // not held, so the card keeps its plain line and spoken label.
  const readHeld = useReadHeld();
  const notReadLine = useMemo(
    () =>
      readHeld.held
        ? t(notReadLineKey({ held: true, resetAt: readHeld.resetAt }), { time: limitUnlockTime(readHeld.resetAt) })
        : undefined,
    [readHeld.held, readHeld.resetAt, t],
  );
  // The same hold for a pending note: says when Mera writes it. Undefined when
  // not held, so the card shows the writing state.
  const noteHeldLine = useMemo(
    () =>
      readHeld.held
        ? t(noteHeldLineKey({ resetAt: readHeld.resetAt }), { time: limitUnlockTime(readHeld.resetAt) })
        : undefined,
    [readHeld.held, readHeld.resetAt, t],
  );

  // The counts card names the articles Mera has not read, under every Show
  // filter: the held card's gap must not vanish because a filter hides the tail.
  useEffect(() => {
    setNotReadWaiting(folded.notReadArticles);
  }, [folded]);
  useEffect(() => () => setNotReadWaiting(null), []);

  // ── Which cards just arrived ──────────────────────────────────────────────
  //
  // Derived DURING render, because Reanimated's `entering` runs when a cell
  // MOUNTS: an effect would fire after the mount it needs to describe and the
  // card would paint plain and then animate, which is a flash rather than an
  // arrival.
  //
  // The whole computation is keyed on `listData`'s IDENTITY, so a re-render
  // with the same list is a no-op and a double render under StrictMode cannot
  // consume the set twice. `listData` is memoised above, so the identity is the
  // honest signal of "the list changed".
  //
  // The first commit deliberately animates NOTHING: on a cold start every row
  // is technically new, and flying the whole first screen in reads as a loading
  // screen rather than as news arriving.
  const seenRowIdsRef = useRef<Set<string> | null>(null);
  const lastListRef = useRef<FeedListItem[] | null>(null);
  const arrivingIdsRef = useRef<Set<string>>(new Set());
  if (lastListRef.current !== listData) {
    lastListRef.current = listData;
    const previous = seenRowIdsRef.current;
    const ids = listData.map((it) => it.id);
    arrivingIdsRef.current =
      previous === null ? new Set() : new Set(ids.filter((id) => !previous.has(id)));
    seenRowIdsRef.current = new Set(ids);
  }

  // Eligibility expires. Without this, a row that arrived while the reader was
  // at the top animates again the first time they scroll far enough down for
  // the windowing to mount it, minutes later, which looks like a glitch rather
  // than an arrival. No cleanup cancellation on purpose, matching the
  // scroll-reset effect below: clearing the set twice is harmless and the timer
  // must not be cancelled by the next ingest.
  useEffect(() => {
    const timer = setTimeout(() => {
      arrivingIdsRef.current = new Set();
    }, ARRIVAL_ELIGIBLE_MS);
    return () => clearTimeout(timer);
  }, [listData]);

  // A new session's list is back at the top, so its first rows are the ones on screen. The list
  // reports only changes, and the old rows' ids would pin the new list as deep as they sank.
  useEffect(() => {
    onScreenIdsRef.current = new Set(renderedIdsRef.current.slice(0, onScreenIdsRef.current.size));
    readerSawRef.current = !!seenBandRef.current() && onScreenIdsRef.current.size > 0;
    shownIdsRef.current = new Set(readerSawRef.current ? onScreenIdsRef.current : NO_IDS);
    resetDeepestSeen();
  }, [ingestedEpoch, shownIdsRef, resetDeepestSeen]);

  // The glow re-reads when the list or the visit's `newSince` changes.
  useEffect(() => {
    recomputeNewBelowRef.current();
  }, [listData, newSince]);
  const minimapSetting = useFeedMinimap();
  // Mera's picks only (owner, R4): no ticks for not-read rows. They lead the
  // rendered list, so a tick's index is its row's. Drawn only with rows to
  // map: an empty Feed keeps equal side margins.
  const mappedCount = show === 'unread' ? 0 : picksCount;
  const minimapOn = minimapSetting && mappedCount > 0;
  const minimapRows = useMemo(
    () => (minimapOn ? listData.slice(0, mappedCount).map((it) => ({ id: it.id, suggestion: it.suggestion })) : []),
    [minimapOn, listData, mappedCount],
  );
  const jumpToRow = useCallback((index: number) => {
    listRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0 });
  }, []);
  // Rows far off screen have no measured layout yet: land near by the average
  // row height, then retry once the window renders there.
  const onScrollToIndexFailed = useCallback(
    (info: { index: number; averageItemLength: number }) => {
      listRef.current?.scrollToOffset({ offset: info.index * info.averageItemLength, animated: false });
      requestAnimationFrame(() => listRef.current?.scrollToIndex({ index: info.index, animated: false }));
    },
    [],
  );
  const newBelowUnmapped = isFocused && newBelow && !minimapOn;
  useEffect(() => {
    if (!newBelowUnmapped || announcedNewBelow) return;
    announcedNewBelow = true;
    AccessibilityInfo.announceForAccessibility(t('feed.newStoriesBelowA11y'));
  }, [newBelowUnmapped, t]);

  // Seed the pin the first time the list is non-empty. This is NOT redundant
  // with the extend inside the ingest effect: on a cold launch the first ingest
  // fires while `listData` is still empty (order empty, candidates just landed),
  // so it would seed nothing — and the NEXT ingest, seconds later, would prepend
  // against an empty pin and reproduce the mid-list-open jump this phase exists
  // to remove.
  useEffect(() => {
    if (layout.above.length === 0 || pinnedIds.length > 0) return;
    setPin((prev) =>
      extendPinFromLayout(prev, deepestSeenIdRef.current, arrivalFloor(renderedIdsRef.current, onScreenIdsRef.current)),
    );
  }, [layout.above, pinnedIds.length, deepestSeenIdRef, extendPinFromLayout, ingestedEpoch]);

  // DEV-only: the FIRST commit at which this screen actually has cards. A
  // useEFFECT, not the memo body above — the memo runs during render, BEFORE
  // commit, so measuring there measures memo evaluation rather than paint.
  // Deliberately not routed through useFeedFunnelLog: its 2500ms trailing
  // debounce would misreport this by 2.5s, in exactly the direction that
  // matters. `mark` is once-per-run, so the dep churn costs nothing.
  useEffect(() => {
    if (listData.length > 0) {
      coldstartTimeline.mark('feed-first-paint', `rows=${listData.length}`);
    }
  }, [listData.length]);

  // How many rows sit in the unviewed block — no longer a rendered boundary
  // (see the header comment), but the funnel diagnostic still reports it as
  // its `dividerIdx`.
  const unviewedCount = useMemo(
    () =>
      countUnviewed(
        scoredRows,
        partitionSnapshot.cardStates,
        partitionSnapshot.openedArticleIds,
      ),
    [scoredRows, partitionSnapshot],
  );

  // DEV-only Metro log of the whole funnel + the rendered cards. Compiled out of
  // release builds; throttled and count-gated in dev (see the hook).
  useFeedFunnelLog(scoredRows, unviewedCount, userGeoLanguageCtx);

  // ── Feedback sheet (shared plumbing) ──
  // The verdict store is `feed-order-store`, keyed by the rep-switch-safe
  // list-item id. The card hands back the suggestion, so the adapter resolves
  // suggestion._id → list-item id via a ref map rebuilt from the live order.
  const openSuggestionBase = useOpenSuggestion('feed');

  const suggestionToItemId = useMemo(() => {
    const m = new Map<string, string>();
    for (const it of data) m.set(it.suggestion._id, it.id);
    return m;
  }, [data]);
  const suggestionToItemIdRef = useRef(suggestionToItemId);
  suggestionToItemIdRef.current = suggestionToItemId;

  /** Stamp a card `viewed` from a suggestion, via the rep-switch-safe key. */
  const markViewedFor = useCallback((s: ForYouSuggestion) => {
    readerActedRef.current = true;
    const key = rowSessionRef.current.rowBySuggestion.get(s._id) ?? suggestionToItemIdRef.current.get(s._id);
    if (key) useFeedOrderStore.getState().markViewed(key);
  }, []);

  // Tap-open. Wrapped HERE rather than inside `useOpenSuggestion`: that hook is
  // shared with Interests, which has no card lifecycle.
  const openSuggestion = useCallback(
    (s: ForYouSuggestion) => {
      markViewedFor(s);
      openSuggestionBase(s);
    },
    [markViewedFor, openSuggestionBase],
  );
  // A card tap: the card's zoom Link navigates, this stamps the card like `openSuggestion`.
  const markOpenedBase = useMarkSuggestionOpened('feed');
  const markOpenedByLink = useCallback(
    (s: ForYouSuggestion) => {
      markViewedFor(s);
      markOpenedBase(s);
    },
    [markViewedFor, markOpenedBase],
  );

  const feedAdapter: VerdictStoreAdapter = {
    // The frozen representative first: it is what the card shows, and the
    // store's own representative may have moved on (feed-row-display.ts).
    keyFor: (s) => rowSessionRef.current.rowBySuggestion.get(s._id) ?? suggestionToItemIdRef.current.get(s._id) ?? null,
    getVerdict: (key) => useFeedOrderStore.getState().verdicts[key]?.verdict ?? null,
    setVerdict: (key, v) => {
      const store = useFeedOrderStore.getState();
      // One line covers a fresh verdict and a clear, so
      // `use-feedback-sheet` (shared with FactFeedScreen) needs no change.
      store.markViewed(key);
      if (v == null) store.clearVerdict(key);
      else store.setVerdict(key, v);
    },
    getPath: (key) => useFeedOrderStore.getState().verdicts[key]?.path,
    setPath: (key, path) => useFeedOrderStore.getState().setPath(key, path),
    getCommitted: (key) => !!useFeedOrderStore.getState().verdicts[key]?.committed,
    setCommitted: (key, committed) =>
      useFeedOrderStore.getState().setCommitted(key, committed),
  };
  // The 'browse_related' nudge ("Show related coverage" on the paywall branch)
  // opens the story's detail screen, whose footer IS the related-articles list.
  // Deliberately `openSuggestion`, not `openSuggestionBase` — a nudge that opens
  // a card must stamp that card's lifecycle exactly like a tap does.
  const {
    onVerdict,
    onAskMera: askMeraBase,
    feedbackHandlers,
  } = useFeedbackSheet(feedAdapter, {
    onOpenSuggestion: openSuggestion,
    onActed: () => {
      readerActedRef.current = true;
    },
  });

  // Ask Mera and Save mark the card `viewed` but deliberately do NOT record an
  // open — skips and these two must stay out of the personalization seen-set.
  // `FeedRow` reads the `viewed` card state for its eye indicator instead.
  const onAskMera = useCallback(
    (s: ForYouSuggestion) => {
      markViewedFor(s);
      askMeraBase(s);
    },
    [markViewedFor, askMeraBase],
  );
  const onSaveToggled = useCallback(
    (s: ForYouSuggestion) => markViewedFor(s),
    [markViewedFor],
  );

  // ── Pull-to-refresh — triggers a feed sync AND a force eviction sweep.
  //    The sweep hangs off `onPullAccepted`, which fires only after the hook's
  //    offline and auth-paused early-returns: force-emptying the feed while
  //    offline would leave nothing able to refill it. `refreshing` tracks the
  //    scheduler's feed-sync flag rather than local state — `trigger()` has four
  //    silent early-returns, three of which resolve in the same tick, so the old
  //    setRefreshing(true)/await/false pattern collapsed the spinner instantly
  //    and the user saw nothing. See components/custom/FeedSyncIndicator. ──
  const { refreshing, onRefresh: onRefreshSync } = useFeedSyncRefresh(reveal);

  // Pull-to-refresh is the explicit "tidy up now" gesture — the one moment the
  // user has unambiguously asked for a fresh view, and the ONLY moment rows are
  // allowed to move. Re-sorting runs even when the sync itself early-returns
  // (offline, paused): it only REORDERS what is already on screen, so there is
  // nothing to be starved of. Nothing is discarded either way.
  const onRefresh = useCallback(() => {
    flushSkips();
    pendingScrollResetRef.current = true;
    resetSession();
    onRefreshSync();
  }, [flushSkips, resetSession, onRefreshSync]);

  // Re-tap the Feed tab icon → scroll to top; tap again at the top → refresh.
  // Deliberately the SAME `onRefresh` the RefreshControl below calls, not
  // `onRefreshSync` and not the scheduler: routing around it would skip
  // flushSkips + the partition-snapshot refresh, and a scheduler-level call can
  // be swallowed by conditions that only gate the SCHEDULED path.
  usePageScrollTarget(listRef, {
    getOffset: () => lastOffsetShared.value,
    onRefresh,
    isRefreshing: refreshing,
  });

  // Reset to the top AFTER the re-sorted list has committed. Scrolling inside
  // `onRefresh` would run before the snapshot state lands, letting
  // `maintainVisibleContentPosition` re-anchor on the reshuffled content
  // afterwards — which is exactly how a refresh from the top used to dump the
  // user 1300–2000px down the feed. `animated: false`, because an animated
  // scroll racing the re-layout produces the same mid-list landing.
  //
  // The extra `requestAnimationFrame` is not superstition: a scrollToOffset
  // issued in the same frame as this re-layout is already known to be
  // dropped. The scroll-to-top FAB hits the same CLASS of drop from a wider
  // window — not this same frame (it's only reachable well after this reset,
  // once the user has scrolled back down past SCROLL_THRESHOLD; the leading
  // suspect for the wider window is `ingest` prepending post-refresh sync
  // results while the user is scrolled down, each prepend re-triggering
  // `maintainVisibleContentPosition`'s anchor adjustment, though that trigger
  // isn't proven, only the drop itself is) — see `scrollToTopWithRetry` in
  // ./scroll-to-top-with-retry.ts, which verifies the scroll landed and
  // retries once if not, rather than trying to name the exact cause. One
  // frame here is imperceptible with the spinner still up.
  useEffect(() => {
    if (!pendingScrollResetRef.current) return;
    pendingScrollResetRef.current = false;
    // Deliberately NO cleanup cancelling this frame. An effect cleanup runs
    // before EVERY re-run, not just unmount, and the flag above is already
    // consumed — so an ingest landing in the next tick would cancel the reset
    // and nothing would ever reschedule it. The `?.` guard makes a post-unmount
    // callback a no-op, which is the only case cancelling would have bought.
    requestAnimationFrame(() => {
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
      // F27: re-seed the pin in the same frame. `resetSession` cleared it, so
      // until the next ingest nothing stopped a sync's arrivals from sorting
      // in above the cards the reader is now looking at, which read as a
      // second jump right after the refresh. Floor-sized (the reader is at the
      // top), and still monotonic from here.
      setPin((prev) => extendPinFromLayout(prev, null, 0));
    });
  }, [partitionSnapshot, listData, extendPinFromLayout]);

  // A Show switch is a new reading session: re-sort, back to the top, no
  // arrival motion for the whole list, then say what is shown and move
  // screen-reader focus to the first row (owner, R7).
  const appLanguage = useAppLanguage();
  const lastShowRef = useRef(show);
  // The partition the switch happened under: the announcement waits for the
  // NEXT one, the re-sorted list.
  const pendingShowAnnounceRef = useRef<object | null>(null);
  useEffect(() => {
    if (lastShowRef.current === show) return;
    lastShowRef.current = show;
    seenRowIdsRef.current = null;
    pendingScrollResetRef.current = true;
    pendingShowAnnounceRef.current = partitionSnapshot;
    resetSession(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, resetSession]);
  // A Feed algorithm change is a new session too: the list re-sorts under the
  // new rules and returns to the top, like a Show switch (no announcement).
  const lastAlgoRef = useRef(algo);
  useEffect(() => {
    if (lastAlgoRef.current === algo) return;
    lastAlgoRef.current = algo;
    seenRowIdsRef.current = null;
    pendingScrollResetRef.current = true;
    resetSession(false);
  }, [algo, resetSession]);
  // Stories changed while nobody was looking, in a list no reader has a place in: a new session at
  // the top, so it opens sorted instead of holding rows by when they arrived. A list the reader has
  // seen stays put (releaseLookRef's first run aside), even at the top: an article they opened
  // there must still be there when they come back.
  useEffect(() => {
    if (!readerSawRef.current && !seenBandRef.current()) scheduleResort();
  }, [allCandidates, orderHydrated, openedHydrated, scheduleResort]);
  useEffect(() => {
    const switchedUnder = pendingShowAnnounceRef.current;
    if (!switchedUnder || switchedUnder === partitionSnapshot) return;
    pendingShowAnnounceRef.current = null;
    const label = t(FEED_SHOW_LABEL_KEY[show]);
    const count = listData.reduce((n, it) => n + it.memberCount, 0);
    AccessibilityInfo.announceForAccessibility(
      t('feed.show.announce', { show: label, count, formatted: formatCount(count, appLanguage) }),
    );
    const firstId = listData[0]?.id;
    if (!firstId) return;
    // After the scroll reset's frame, so the first row is mounted at the top.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const tag = findNodeHandle(rowNode(firstId) as never);
        if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
      }),
    );
  }, [partitionSnapshot, listData, show, t, appLanguage, rowNode]);

  // Compose the collapsible-header handler with a scroll-tick notifier (drives
  // deferred TranslatableDynamic translation as items enter the viewport).
  const tickHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      // Only a real offset change ticks: a programmatic setContentOffset to
      // the same place must not feed a layout loop.
      if (e.contentOffset.y === lastOffsetShared.value) return;
      runOnJS(notifyScrollTick)();
      // Mirror the raw offset every frame (UI thread, no bridge crossing, no
      // re-render) for the re-tap's "am I at the top" read.
      lastOffsetShared.value = e.contentOffset.y;
    },
  });
  // The list pads by headerHeight + PAGE_CONTENT_GAP (FeedScreen's CONTENT_TOP_GAP).
  const { pastHeader, onListHeaderLayout, anchorHandler } = useAnchorPastHeader(headerHeight + PAGE_CONTENT_GAP);
  const onScroll = useComposedEventHandler([scrollHandler, tickHandler, anchorHandler]);

  // ── Empty-state chain (the same priority as the Interests page's) ──
  // No facts and nothing to show: a country to read news from fills Explore, not this Feed.
  const hasFacts = useHasFacts();
  // A followed story is something to read for too.
  const hasFollows = useStoriesFollowed();
  // The reader deleted their last fact, and every stored article went with it. The order store never
  // drops a row for an empty pool (a launch looks the same), so forget its rows in memory and the
  // session: the list a restart would show. The saved order and everything stored stay as they are.
  const hadFactsRef = useRef(false);
  const emptied = suggestionsHydrated && suggestions.length === 0;
  useEffect(() => {
    if (hasFacts) hadFactsRef.current = true;
    if (!emptied || hasFacts !== false || !hadFactsRef.current || listDataRef.current.length === 0) return;
    useFeedOrderStore.setState({ itemsById: {} });
    resetSession(false);
  }, [emptied, hasFacts, resetSession]);
  const noFacts = hasFacts === false && hasFollows === false && suggestionsHydrated && partitionSnapshot.seeded && allRowsCount === 0;
  // Shared derivation (see components/custom/FeedSyncIndicator) — used here only
  // for the empty-state chain and the header auto-reveal. The header indicator
  // OR-s in the scheduler flag on its own.
  // Same subscription as `narrating` above, named for its other readers
  // (the empty-state chain and the header auto-reveal). One hook call, so the
  // two can never disagree about whether a run is in flight.
  const isFeedProcessing = narrating;

  // Auto-reveal the header on an error state or while the list is empty
  // (preparing / no interests yet) so the header chrome is never hidden
  // under a collapsed header when the user most needs it.
  useEffect(() => {
    const isEmptyState =
      allRowsCount === 0 &&
      (noFacts || isFeedProcessing || lastProcessingRunFinishedAt === null);
    if (errorMessage || isEmptyState) {
      reveal();
    }
  }, [errorMessage, allRowsCount, noFacts, isFeedProcessing, lastProcessingRunFinishedAt, reveal]);

  // F2: while the local cache is still loading on launch, the list is empty for
  // a reason that is NOT "nothing to show". Draw nothing for 200ms, then a
  // static skeleton, and never the "preparing your feed" or "caught up" cards.
  // Unread rows need no saved order, so they count before the snapshot is seeded, while `listData` is
  // still held empty: until then the list is loading, never "a filter with nothing in it".
  const seeded = partitionSnapshot.seeded;
  const warmup = useFeedWarmup({
    seeded,
    candidateCount: candidates.length,
    renderedCount: seeded ? allRowsCount : 0,
    ingested: ingestedCandidates,
    suggestionsHydrated,
    announcement: t('feed.loadingA11y'),
  });

  // An empty Feed past its first run still leads with the counts card
  // (collapsed), the same branch of the empty chain that shows the shortcuts.
  // Without `active`, so the card is already there as the page slides in.
  // The UNFILTERED lists: a Show filter with nothing to show is its own empty
  // state (FeedScreen), not the Feed's.
  const emptyHere =
    allRowsCount === 0 &&
    warmup !== 'blank' &&
    warmup !== 'skeleton' &&
    !isLoading &&
    !errorMessage &&
    !noFacts &&
    lastProcessingRunFinishedAt !== null;
  const hasRows = seeded && allRowsCount > 0;

  // Tail rows Mera has since scored (and scored stories sharing a member with
  // one) are withheld until the next session, which is when they land: the
  // pill names the ones that would land as new cards. The opened set is read, not subscribed
  // (see FeedRow): an open blurs the Feed, and the next candidates change re-reads it.
  // A withheld story still on screen as a tail card (Mera read it there) stays out: `buried` counts it.
  const withheldScored = useMemo(() => {
    const tailMembers = new Set(tail.flatMap((it) => it.memberIds));
    const arriving = new Set(
      allCandidates.filter((c) => folded.withheld.has(c.id) && !c.memberIds.some((m) => tailMembers.has(m))).map((c) => c.id),
    );
    return countWithheldArrivals(
      allCandidates.filter((c) => !isNotRead(c.suggestion)),
      arriving,
      order,
      itemsById,
      useOpenedStoriesStore.getState().articleIds,
    );
  }, [allCandidates, folded, tail, order, itemsById]);
  /** What the pill offers: picks held or withheld until the next session, and those that landed out of order. */
  const held = layout.heldCount + withheldScored + buried;

  // With automatic insert off (For you > Profile), hold new picks for the whole
  // session once the first run has finished: the Feed does not insert them while the
  // reader is looking. On (the default), picks join below the screen as they arrive. They wait behind the NewStoriesPill
  // and land only on a new session (pill tap, pull, a long background return, a Show or
  // Feed algorithm change), whose resetSession re-opens the pin and bumps `sessionEpoch`;
  // it re-closes here with the grown pick set. Keyed on the epoch, not a flag reset in
  // resetSession: a Show or algorithm reset runs inside an effect, and this effect then
  // runs in the same commit with the pre-reset layout, whose rows it would pin
  // (layoutSeededRef's trap). The epoch in this closure is that layout's own.
  const heldEpochRef = useRef<number | null>(null);
  const closePin = useCallback((l: FeedLayout) => {
    setPin((prev) =>
      prev.closed
        ? prev
        : { ids: l.above.map((it) => it.id), closed: true },
    );
  }, []);
  useEffect(() => {
    if (algo.autoInsert) return;
    if (!foldReadiness.ready || ingestedEpoch !== sessionEpoch || heldEpochRef.current === sessionEpoch) return;
    closePin(layout);
    heldEpochRef.current = sessionEpoch;
  }, [algo.autoInsert, foldReadiness.ready, layout, sessionEpoch, ingestedEpoch, closePin]);

  // Automatic insert off only: the first run of a session that opens on a screenful of stored picks (pill tap, pull,
  // tab re-tap, long background return, cold launch with a stored feed) holds new picks
  // too, from the first ingest after the list reports rows on screen (owner): a run on a
  // backlog takes minutes, and its picks used to sort in below the screen unannounced. A
  // screenful is the list's own measure: some pick the session opened with is off screen.
  // A Feed that starts with less (first launch, right after onboarding) keeps filling in
  // live for the whole run, however many picks arrive; the choice is made once per session,
  // never from a layout older than the session's own first ingest.
  const fillDecidedEpochRef = useRef<number | null>(null);
  const holdFirstRunRef = useRef(() => {});
  holdFirstRunRef.current = () => {
    if (algo.autoInsert || foldReadiness.ready || !partitionSnapshot.seeded || ingestedEpoch !== sessionEpoch) return;
    if (fillDecidedEpochRef.current === sessionEpoch) return;
    const opened = layout.above.filter((it) => sessionStartIdsRef.current.has(it.id));
    const onScreen = opened.filter((it) => onScreenIdsRef.current.has(it.id)).length;
    if (onScreen === 0) return;
    fillDecidedEpochRef.current = sessionEpoch;
    if (onScreen < opened.length) closePin(layout);
  };

  return {
    listRef,
    listData,
    picksCount,
    show,
    noteHeldLine,
    notReadDividerOn,
    notReadLine,
    leavingIds,
    onLeaveGone,
    discardedSection,
    discardedOpen,
    toggleDiscarded,
    held,
    scoredCount: scoredRows.length,
    allRowsCount,
    liveById,
    rowSessionRef,
    arrivingIdsRef,
    arrivalMotion,
    newSince,
    registerRow,
    viewabilityConfigCallbackPairs,
    onScrollToIndexFailed,
    onScroll,
    pastHeader,
    onListHeaderLayout,
    flushSkips,
    refreshing,
    onRefresh,
    openSuggestion,
    markOpenedByLink,
    onVerdict,
    onAskMera,
    onSaveToggled,
    feedbackHandlers,
    warmup,
    isLoading,
    errorMessage,
    noFacts,
    isFeedProcessing,
    lastProcessingRunFinishedAt,
    emptyHere,
    hasRows,
    issue: useFeedIssue(),
    minimapOn,
    minimapRows,
    minimapFirst,
    minimapLast,
    jumpToRow,
    headerHeight,
    windowHeight,
  };
}
