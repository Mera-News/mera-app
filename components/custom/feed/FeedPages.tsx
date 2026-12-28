// The For you tab's pages: Feed (FeedPage) and Profile (ProfileHub, id
// `profile`: the facts, then the Config rows), a fixed group (only World is arranged). No bell: the inbox is
// Library's. The Feed page is keep-mounted in the pager (PAGE_META), so its
// reading session survives any swipe.
//
// The Feed page's header carries the scoring progress along its bottom edge;
// it fades out on the other pages.

import FeedHeaderProgress from '@/components/custom/feed/FeedHeaderProgress';
import FeedPage from '@/components/custom/feed/FeedPage';
import { FEED_PAGE_ICONS, PAGE_META, tabForSurface } from '@/components/custom/nav/page-registry';
import TabPages from '@/components/custom/nav/TabPages';
import type { PagePill, PageRenderProps } from '@/components/custom/nav/types';
import ProfileHub from '@/components/custom/you/ProfileHub';
import { setTabDot, useCurrentSurface } from '@/components/custom/nav/current-surface';
import LockedForYou from '@/components/custom/for-you/locked/LockedForYou';
import LockedLoading from '@/components/custom/for-you/locked/LockedLoading';
import { usePageOrder } from '@/lib/navigation/page-order';
import { buildFeedList } from '@/lib/stores/feed-list-selector';
import { useForYouSuggestions } from '@/lib/stores/selectors';
import { useMeraAi } from '@/lib/subscription/use-mera-ai';
import { useIsFocused } from 'expo-router';
import { OriginalToggle, OriginalViewContext, useOriginalView } from '@/components/custom/original-view/OriginalView';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

const NO_EXCLUSIONS: Set<string> = new Set();

/**
 * The Feed tab's dot (FinalFeed #13): the reader left while the Feed was still
 * empty, and its first stories landed while they were elsewhere. Keyed on the
 * candidate pool (the store, which fills without focus), not on the list,
 * which stops ingesting off screen once the reader has seen it. Cleared on opening the tab. Counted only
 * while the tab is unfocused, so the Feed's own render pays nothing.
 */
export function useFeedTabDot(locked = false): void {
  // The tab, not the index screen: Profile's screens are pushed in this stack, and a push there
  // blurs the index while the reader is still in For you.
  const indexFocused = useIsFocused();
  const surface = useCurrentSurface();
  const focused = indexFocused || (surface !== null && tabForSurface(surface) === 'feed');
  const suggestions = useForYouSuggestions();
  const emptyAtLeave = useRef<boolean | null>(null);
  useEffect(() => {
    if (!focused) return;
    setTabDot('feed', false);
    emptyAtLeave.current = null;
  }, [focused]);
  useEffect(() => {
    // Free has no feed to fill: the lock never lights the tab.
    if (focused || locked) return;
    const empty =
      buildFeedList(suggestions, NO_EXCLUSIONS, Date.now(), null, { includeReasonPending: true }).length === 0;
    if (emptyAtLeave.current === null) emptyAtLeave.current = empty;
    else if (emptyAtLeave.current && !empty) setTabDot('feed', true);
  }, [focused, suggestions, locked]);
}

export function FeedPages() {
  // Off is Free: the locked screen replaces the pager, so there is no header, Feed bar or progress.
  // Unknown shows loading, never the lock. Pages and hooks below run for every answer (hook order).
  const meraAi = useMeraAi();
  useFeedTabDot(meraAi === 'off');
  const { t } = useTranslation();
  const order = usePageOrder('feed');
  const pills: PagePill[] = useMemo(
    () =>
      // No pill dot: no on-device "new since seen" signal exists for the Feed
      // outside the list (the tab dot covers its first stories).
      order.map((id) => ({ id, label: t(PAGE_META[id].labelKey), icon: FEED_PAGE_ICONS[id as keyof typeof FEED_PAGE_ICONS] })),
    [order, t],
  );

  const renderPage = useCallback(({ pageId, active, header }: PageRenderProps) => {
    switch (pageId) {
      case 'feed':
        return <FeedPage active={active} header={header} />;
      case 'profile':
        return <ProfileHub header={header} active={active} />;
      default:
        return null;
    }
  }, []);

  // The scoring progress along the header's bottom edge, the Feed page's only
  // (it fades out with the swipe to Profile).
  const feedIndex = Math.max(0, pills.findIndex((p) => p.id === 'feed'));
  const headerEdge = useMemo(() => <FeedHeaderProgress pageIndex={feedIndex} />, [feedIndex]);
  const view = useOriginalView();

  if (meraAi === 'off') return <LockedForYou />;
  if (meraAi === 'unknown') return <LockedLoading />;

  return (
    <OriginalViewContext.Provider value={view}>
    <View style={{ flex: 1 }}>
      <TabPages
        tab="feed"
        pages={pills}
        renderPage={renderPage}
        headerEdge={headerEdge}
        // Only while there is something to switch: a side slot narrows the track.
        trailing={view.available || view.on ? <OriginalToggle compact /> : undefined}
        // Not `fullWidth`: a centred track only as wide as its names (owner). In long languages
        // the icons go first, then the names shrink, then scroll.
        testID="feed-pages"
      />
    </View>
    </OriginalViewContext.Provider>
  );
}

export default FeedPages;
