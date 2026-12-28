// The tab shell: the page strip header, one collapsing header shared by the
// tab's pages, the page swipe (PagePager, within this tab only),
// and Explore's remove mode. Content lanes render it from their page-set
// component (FeedPages, StoriesPages, WorldPages, LibraryPages, YouPages)
// and draw only their pages. A one-page tab (Stories, Settings) shows its
// heading where the track would be.
//
//  - The active page is tracked by ID, so a reorder, or World adding or
//    removing a country, never moves the reader. If the active page goes
//    away (its country removed), its left neighbour takes over.
//  - A page is `active` only while it is the visible page AND this screen is
//    focused (tab focused, nothing pushed over it in the tab's stack).
//  - Page requests arrive through navigate-to-page's one-shot pending store
//    (`navigateToPage`: shortcuts, redirect stubs, deep links), taken on
//    focus, or at once while focused, and only once its page is in the set.
//    A plain tap on the tab keeps the page it was on.
//  - The surface is reported for the Mera button and the jump-origin Back.
//  - One collapsing header for all pages, as the Dashboard had: a page change
//    reveals it and resets its scroll origin (pages keep their own offsets).
//  - Explore's remove mode (owner): a long press on a chip shows × on every
//    removable chip and a grip on every chip, and the held one can be dragged
//    (use-chip-drag), one after another; a tap outside the chips, a chip tap, a page change or
//    leaving the tab ends it. Nothing else changes while it is on.
//  - Setup (lib/setup/setup-store): Explore's page opens nothing and still scrolls, no chip is held or dragged,
//    a tap on the open tab does nothing, and For you's two pages are fixed.
//  - While Explore's add field is open (`adding`) the chips carry their × too, and the matches lie
//    over the page from the header's bottom edge.

import StatusBarScrim from '@/components/custom/StatusBarScrim';
import { hapticSelection } from '@/lib/haptics';
import { useCollapsibleHeader } from '@/lib/hooks/use-collapsible-header';
import { isSetupOn, reportSetupHole, useSetupOn, useSetupStep } from '@/lib/setup/setup-store';
import { useIsFocused, useNavigation, useRoute } from 'expo-router';
import { scrollToTopWithRetry } from '@/components/custom/feed/scroll-to-top-with-retry';
import {
  decideTabPressAction,
  findTabAncestor,
  tabRouteKeyFor,
  type TabNavLike,
} from './tab-press';
import { useMotionAllowed } from '@/lib/motion-gate';
import { SpotTopContext } from '@/components/custom/setup/SetupSpot';
import { bumpTranslationEpoch } from '@/lib/translation-queue';
import { noteActivePage } from '@/lib/navigation/resume-spot';
import { TAB_BAR_HEIGHT, useTabBarTop } from '@/lib/navigation/tab-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, useWindowDimensions, View, type ViewInstance } from 'react-native';
import Animated, { runOnJS, useAnimatedScrollHandler } from 'react-native-reanimated';
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  clearHeaderBottom,
  clearSurface,
  headerBottomInWindow,
  reportHeaderBottom,
  reportSurface,
} from './current-surface';
import { consumePendingPage, peekPendingPage, usePendingPageRequest } from './navigate-to-page';
import PagePager from './PagePager';
import { createPageActiveSource, PageActiveContext, PageTapsOffContext } from './page-active';
import { survivingPage } from './tab-swipe';
import { PageScrollContext, retapTarget, scrollListToTop, type PageScrollTarget, type RegisterPageScroll } from './page-scroll';
import PageStrip, { HEADER_BOTTOM_PAD, HEADER_HEIGHT, HEADER_SIDE_PAD, HEADER_TOP_PAD } from './PageStrip';
import { PAGE_SIDE_INSET, pageMeta, TAB_LABEL_KEYS, isPlacePage, type PageId } from './page-registry';
import { tabSwipeProgress } from './swipe-progress';
import type { PageHeaderBinding, TabPagesProps } from './types';

export { HEADER_HEIGHT };


const TabPages: React.FC<TabPagesProps> = ({
  tab,
  pages,
  renderPage,
  group = '',
  settled,
  onPick,
  endClear,
  uncovered,
  top,
  removablePage,
  onRemovePage,
  onReorderPages,
  adding,
  leading,
  trailing,
  headerEdge,
  title,
  fullWidth,
  testID,
}) => {
  const { t } = useTranslation();
  // iOS: once any keyboard has opened, a tab not visited yet reports insets of 0 (safe-area-context
  // measures it off screen), and its first frames would draw the title over the clock.
  const insetTop = Math.max(
    useSafeAreaInsets().top,
    Platform.OS === 'ios' ? (initialWindowMetrics?.insets.top ?? 0) : 0,
  );
  const focused = useIsFocused();
  // A native scroll sends no touch event: the lists' own scroll says the reader moved on from the top.
  const scrolled = useCallback(
    (y: number) => {
      'worklet';
      if (y > 8 && onPick) runOnJS(onPick)();
    },
    [onPick],
  );
  const { scrollHandler, headerStyle, onHeaderLayout, headerHeight, reveal, resetScrollOrigin, hidden } =
    useCollapsibleHeader(scrolled);

  const ids = useMemo(() => pages.map((p) => p.id), [pages]);
  // Per group, so a side that is opened again shows the page it was left on.
  const [chosen, setChosen] = useState<Readonly<Record<string, PageId | null>>>(() => ({ [group]: peekPendingPage(tab) }));
  const lastIndexRef = useRef<Record<string, number>>({});
  // The page on screen. With none picked yet the first one shows, and another may become first (a star moves a
  // favourite up, a drag moves a tab). A ref: the new order can render before a state set beside it.
  const keptRef = useRef<Record<string, PageId>>({});
  const activeId = survivingPage(ids, chosen[group] ?? keptRef.current[group] ?? ids[0] ?? null, lastIndexRef.current[group] ?? 0);
  const index = activeId ? Math.max(0, ids.indexOf(activeId)) : 0;
  lastIndexRef.current[group] = index;
  if (settled && activeId) keptRef.current[group] = activeId;
  const setupOn = useSetupOn();
  // Setup shows Explore, and the Feed on its own question, to scroll only.
  const step = useSetupStep();
  const onFeed = step === 'feed';
  const dead = setupOn && (tab === 'world' || (tab === 'feed' && onFeed));
  // Explore's remove mode: × on the removable chips.
  const [removing, setRemoving] = useState(false);
  const canRemove = Boolean(removablePage && onRemovePage);
  const closeAdding = adding?.onClose;
  useEffect(() => {
    if (focused) return;
    setRemoving(false);
    closeAdding?.();
  }, [focused, closeAdding]);

  const select = useCallback(
    (id: PageId) => {
      setChosen((prev) => ({ ...prev, [group]: id }));
      reveal();
      resetScrollOrigin();
    },
    [group, reveal, resetScrollOrigin],
  );

  // Another set of pages: as on a page change, the header shows and its scroll starts again.
  const shownGroup = useRef(group);
  useEffect(() => {
    if (shownGroup.current === group) return;
    shownGroup.current = group;
    setRemoving(false);
    closeAdding?.();
    reveal();
    resetScrollOrigin();
  }, [group, reveal, resetScrollOrigin, closeAdding]);

  // The reader moved to another page (pill tap or swipe): a selection tick.
  // Requests from elsewhere land silently.
  // Only here, never in `select`: a page set in code (mount, restore, a page
  // request) must not drop the translations its own page just queued.
  const pick = useCallback(
    (id: PageId) => {
      setRemoving(false);
      onPick?.();
      if (id !== activeId) {
        // The reader chose a page: an unanswered request no longer applies.
        consumePendingPage(tab);
        void hapticSelection();
        bumpTranslationEpoch(`page:${isPlacePage(id) ? 'place' : id}`);
      }
      select(id);
    },
    [activeId, select, tab, onPick],
  );

  // ── Requests from elsewhere: a page ──
  const request = usePendingPageRequest();
  useEffect(() => {
    if (!focused || ids.length === 0) return;
    // Left in place until its page exists: countries and followed publications load after the focus.
    const wanted = peekPendingPage(tab);
    if (!wanted || !ids.includes(wanted)) return;
    consumePendingPage(tab);
    select(wanted);
  }, [focused, request, ids, tab, select]);

  // ── Surface for the Mera button and the jump-origin Back ──
  useEffect(() => {
    if (!focused || !activeId) return undefined;
    reportSurface(activeId);
    return () => clearSurface(activeId);
  }, [focused, activeId]);

  // ── Header bottom, for the Mera button's top corners (outside this tree) ──
  // The EXPANDED header's bottom edge in WINDOW coordinates, whatever the
  // collapse state: the Mera button never moves during a scroll (owner). The
  // header is absolute at this view's top and includes the status bar inset,
  // so its bottom is this view's window y plus the header's measured height.
  // The root is measured, never the header, which translates when collapsed.
  const rootRef = useRef<ViewInstance>(null);
  const [rootY, setRootY] = useState<number | null>(null);
  // The track row's block (status inset included).
  const [stripHeight, setStripHeight] = useState(0);
  const measureRoot = useCallback(() => {
    rootRef.current?.measureInWindow((_x, y) => {
      if (Number.isFinite(y)) setRootY((prev) => (prev === y ? prev : y));
    });
  }, []);
  useEffect(() => {
    if (focused) measureRoot();
  }, [focused, measureRoot]);
  useEffect(() => {
    if (!focused || stripHeight <= 0 || rootY === null) return;
    reportHeaderBottom(`tab:${tab}`, headerBottomInWindow(rootY, stripHeight));
  }, [focused, stripHeight, rootY, tab]);
  // Cleared only on blur or unmount, so a re-report never flickers through null.
  useEffect(() => {
    if (!focused) return undefined;
    return () => clearHeaderBottom(`tab:${tab}`);
  }, [focused, tab]);


  // Setup's cover leaves this much open. Worked out, not measured: the list moves under it. The header does
  // not collapse in setup, so the place holds.
  const chipsOpen = !!uncovered?.chips;
  const pageOpen = onFeed && tab === 'feed' ? true : !!uncovered?.page;
  const { width, height } = useWindowDimensions();
  const measuredBar = useTabBarTop();
  // Inside a tab the insets already hold the bar, so only the window's own tell an early measure from it.
  const bare = initialWindowMetrics?.insets.bottom ?? 0;
  const barTop = measuredBar !== null && measuredBar > bare ? measuredBar : bare + TAB_BAR_HEIGHT;
  const openFrom = chipsOpen ? insetTop + HEADER_HEIGHT : headerHeight;
  const openTo = pageOpen ? height - barTop : headerHeight;
  useEffect(() => {
    if (!(chipsOpen || pageOpen) || !headerHeight) return undefined;
    reportSetupHole('page', { x: 0, y: openFrom, w: width, h: openTo - openFrom, r: 0, level: null });
    return () => reportSetupHole('page', null);
  }, [chipsOpen, pageOpen, headerHeight, openFrom, openTo, width, step]);

  const header: PageHeaderBinding = useMemo(
    () => ({ scrollHandler, headerHeight, hidden, reveal }),
    [scrollHandler, headerHeight, hidden, reveal],
  );
  // Only the VISIBLE page drives the header. The warm neighbours share the
  // pager window and would otherwise feed it their own offsets: a neighbour's
  // event at y = 0 reads as "at the top" and reveals the header under a list
  // scrolled hundreds of points down.
  const idleScroll = useAnimatedScrollHandler({ onScroll: () => {} });
  const idleHeader: PageHeaderBinding = useMemo(
    () => ({ ...header, scrollHandler: idleScroll }),
    [header, idleScroll],
  );
  const keep = useMemo(
    () => ids.map((id, i) => (pageMeta(id).keepMounted ? i : -1)).filter((i) => i >= 0),
    [ids],
  );
  // ── A re-tap of this tab scrolls the visible page to the top (page-scroll.ts) ──
  // Each panel registers its list through the context; the tab's `tabPress`
  // goes to the visible page's. With a screen pushed in the tab's stack this
  // root is not focused: the native bar pops it, and this stays out.
  const scrollTargets = useRef(new Map<PageId, PageScrollTarget>());
  const registers = useRef(new Map<PageId, RegisterPageScroll>());
  const registerFor = useCallback((id: PageId): RegisterPageScroll => {
    let r = registers.current.get(id);
    if (!r) {
      r = (target) => {
        scrollTargets.current.set(id, target);
        return () => {
          if (scrollTargets.current.get(id) === target) scrollTargets.current.delete(id);
        };
      };
      registers.current.set(id, r);
    }
    return r;
  }, []);
  const motionAllowed = useMotionAllowed();
  const navigation = useNavigation();
  const route = useRoute();
  const retap = useRef({ activeId, reveal, motionAllowed });
  retap.current = { activeId, reveal, motionAllowed };

  // The resume spot restores this tab's page, never its scroll (owner).
  useEffect(() => {
    if (activeId) noteActivePage(tab, activeId);
  }, [tab, activeId]);
  useEffect(() => {
    const own = navigation as unknown as TabNavLike;
    const tabs = findTabAncestor(own, tab);
    if (!tabs) return undefined;
    return tabs.addListener('tabPress', (event) => {
      if (isSetupOn()) return;
      const { activeId: active, reveal: show, motionAllowed: moving } = retap.current;
      const target = retapTarget(scrollTargets.current, active, false);
      if (!target) return;
      const opts = target.options.current ?? {};
      const read = opts.getOffset;
      const action = decideTabPressAction({
        isForThisTab: !!event?.target && event.target === tabRouteKeyFor(tabs.getState?.(), tab, route.key),
        isFocused: own.isFocused(),
        // Unknown offset: a re-tap always scrolls.
        offset: read ? read() : Number.POSITIVE_INFINITY,
        canRefresh: !!opts.onRefresh,
        isRefreshing: !!opts.isRefreshing,
      });
      if (action === 'scroll-to-top') {
        show();
        // A list that reports its offset gets the verified, retried scroll;
        // Reduce Motion and Lite jump.
        const ref = target.ref as Parameters<typeof scrollToTopWithRetry>[0];
        if (read && moving && target.ref.current?.scrollToOffset) scrollToTopWithRetry(ref, read);
        else scrollListToTop(target.ref, moving);
      } else if (action === 'refresh') {
        opts.onRefresh?.();
      }
    });
  }, [navigation, route.key, tab]);

  // One stable page-active source per page, flipped in an effect: a new
  // context value would re-render every card under every panel.
  const activeSources = useRef(new Map<PageId, ReturnType<typeof createPageActiveSource>>());
  const activeSourceFor = useCallback(
    (id: PageId) => {
      let source = activeSources.current.get(id);
      if (!source) {
        source = createPageActiveSource(id === activeId);
        activeSources.current.set(id, source);
      }
      return source;
    },
    [activeId],
  );
  useEffect(() => {
    activeSources.current.forEach((source, id) => source.set(id === activeId));
  }, [activeId]);

  const renderPanel = useCallback(
    (i: number, pageActive: boolean) => (
      <PageScrollContext.Provider value={registerFor(ids[i])}>
        <PageActiveContext.Provider value={activeSourceFor(ids[i])}>
          {renderPage({
            pageId: ids[i],
            active: pageActive && focused,
            header: pageActive ? header : idleHeader,
          })}
        </PageActiveContext.Provider>
      </PageScrollContext.Provider>
    ),
    [renderPage, ids, focused, header, idleHeader, registerFor, activeSourceFor],
  );

  const tabLabel = t(TAB_LABEL_KEYS[tab]);
  const endModes = () => {
    setRemoving(false);
    closeAdding?.();
  };

  if (!activeId) return <View style={styles.fill} testID={testID} />;

  return (
    <View ref={rootRef} onLayout={measureRoot} style={styles.fill} testID={testID}>
      {/* Remove mode and the add field: a touch on the page ends them. A tap opens nothing under it, and the
          page still scrolls: nothing may lie over it or claim its touch (PageTapsOffContext). Where setup's
          cover leaves the page open, the cards take the tap and say why they stay closed. Never
          collapsed: a view that comes and goes around the page would cut a scroll short. */}
      <View
        style={styles.fill}
        collapsable={false}
        testID={testID ? `${testID}-body` : undefined}
        {...(removing || adding ? { onTouchEnd: endModes, onTouchCancel: endModes } : null)}
        {...(dead ? ({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const) : null)}
      >
      <PageTapsOffContext.Provider value={removing || (!!adding && !(setupOn && pageOpen))}>
      <SpotTopContext.Provider value={headerHeight}>
      <PagePager
          // A new set of pages is not a slide between two of them.
          key={group}
          index={index}
          count={ids.length}
          keyOf={(i) => ids[i]}
          renderPanel={renderPanel}
          keep={keep}
          onIndexChange={(i) => pick(ids[i])}
          enabled={!(setupOn && tab === 'feed')}
          progress={tabSwipeProgress(tab)}
          testID={testID ? `${testID}-pager` : undefined}
        />
      </SpotTopContext.Provider>
      </PageTapsOffContext.Provider>
      </View>

      {/* Stays behind the clock once the header has slid away. */}
      {tab !== 'library' ? <StatusBarScrim /> : null}

      {/* For you, Explore and the heading tabs (Stories, Settings): an
          opaque page-colour header, status bar included, so content
          scrolling under it never makes it unreadable. Library: TRANSPARENT
          (owner), content runs up under the clock. Either way it slides away
          with the header. */}

      <Animated.View
        testID={testID ? `${testID}-header` : undefined}
        onLayout={onHeaderLayout}
        // box-none: the header must not swallow a pull-to-refresh that starts
        // under it; only its controls take touches.
        pointerEvents="box-none"
        style={[styles.header, setupOn ? null : headerStyle]}
      >
        {tab !== 'library' ? (
          <View pointerEvents="none" style={StyleSheet.absoluteFill} className="bg-page" testID="tab-header-glass" />
        ) : null}
        {/* Symmetric sides, so a segmented track centres on the SCREEN. */}
        <View
          pointerEvents="box-none"
          onLayout={(e) => {
            const h = e.nativeEvent.layout.height;
            setStripHeight((prev) => (prev === h ? prev : h));
          }}
          style={{
            paddingTop: insetTop + HEADER_TOP_PAD,
            paddingBottom: HEADER_BOTTOM_PAD,
            paddingHorizontal: HEADER_SIDE_PAD,
          }}
        >
          <PageStrip
            tabLabel={tabLabel}
            pages={pages.filter((p) => !p.hidden)}
            activeId={activeId}
            onSelect={pick}
            // World keeps a scrolling row (its countries can grow); a
            // one-page tab shows its heading; every other tab is one track.
            variant={tab === 'world' ? 'scroll' : pages.length === 1 ? 'title' : 'segmented'}
            fullWidth={fullWidth}
            progress={tabSwipeProgress(tab)}
            leading={leading}
            trailing={trailing}
            top={top}
            title={title}
            removing={removing || !!adding}
            removable={canRemove ? removablePage : undefined}
            onLongPressPill={canRemove && !setupOn ? () => setRemoving(!adding) : undefined}
            dead={setupOn && !(tab === 'world' && chipsOpen)}
            crossInside={!!adding}
            endClear={endClear}
            onRemovePill={onRemovePage}
            onReorder={onReorderPages}
          />
        </View>
        {/* Absolute, so neither the header height nor stripHeight counts it. */}
        {headerEdge ? (
          <View pointerEvents="none" style={styles.headerEdge}>
            {headerEdge}
          </View>
        ) : null}
      </Animated.View>

      {adding ? (
        <View pointerEvents="box-none" style={[styles.matches, { top: headerHeight }]} testID="explore-add-matches">
          {adding.list(headerHeight)}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // On the page's side inset; the header's own bottom pad stays under it.
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
  },
  headerEdge: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  matches: { position: 'absolute', marginTop: 5, bottom: 0, left: 0, right: 0, zIndex: 10, paddingHorizontal: PAGE_SIDE_INSET },
});

export default TabPages;
