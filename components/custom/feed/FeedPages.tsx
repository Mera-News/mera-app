// The Feed tab's pages, everything new for the reader: Feed (two views,
// FeedPage) and Stories, a fixed group (only World is arranged). Notifications
// is a screen pushed from the bell at the header's end (owner). The Feed page is keep-mounted in the pager (PAGE_META), so
// its reading session survives any swipe or reorder.
//
// The Feed page's header carries the scoring progress along its bottom edge;
// it fades out on the other pages. The View chip lives on the counts card.

import FeedHeaderProgress from '@/components/custom/feed/FeedHeaderProgress';
import FeedPage from '@/components/custom/feed/FeedPage';
import { PAGE_META } from '@/components/custom/nav/page-registry';
import TabPages from '@/components/custom/nav/TabPages';
import type { PageDot, PagePill, PageRenderProps } from '@/components/custom/nav/types';
import TrackedStoriesScreen from '@/components/custom/tracked-stories/TrackedStoriesScreen';
import { setTabDot } from '@/components/custom/nav/current-surface';
import { useStoriesUnopened } from '@/components/custom/tracked-stories/use-stories-unopened';
import { usePageOrder } from '@/lib/navigation/page-order';
import { buildFeedList } from '@/lib/stores/feed-list-selector';
import { useForYouSuggestions } from '@/lib/stores/selectors';
import { useIsFocused } from 'expo-router';
import { observeUnreadCount } from '@/lib/database/services/notification-service';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { RingButton } from '@/components/custom/nav/HelpButton';
import { navigateToPage } from '@/components/custom/nav/navigate-to-page';
import { useColors } from '@/lib/theme/tokens';

/** Lazy, so the pill strip's graph never loads the SQLite singleton at import. */
function trackedService(): typeof import('@/lib/database/services/tracked-story-service') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@/lib/database/services/tracked-story-service');
}

/** Stories' dot: something new in a followed story, or one never opened (a dot, never a count). */
function useStoriesDot(): PageDot {
  const [unseen, setUnseen] = useState(0);
  const unopened = useStoriesUnopened();
  useEffect(() => {
    const sub = trackedService()
      .observeUnseenTotal()
      .subscribe({ next: setUnseen, error: () => setUnseen(0) });
    return () => sub.unsubscribe();
  }, []);
  return { visible: unseen > 0 || unopened };
}

const NO_EXCLUSIONS: Set<string> = new Set();


/** The bell's dot: lit while anything is unread. Opening Notifications marks rows read, which clears it. */
function useUnreadNotifications(): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const sub = observeUnreadCount().subscribe((n) => setVisible(n > 0));
    return () => sub.unsubscribe();
  }, []);
  return visible;
}

/** The Feed header's bell (owner): opens Notifications as a screen pushed from the right. */
function NotificationsBell() {
  const { t } = useTranslation();
  const colors = useColors();
  const unread = useUnreadNotifications();
  return (
    <View>
      <RingButton
        icon="notifications-none"
        onPress={() => navigateToPage('notifications')}
        label={t(PAGE_META.notifications.labelKey)}
        testID="feed-notifications-bell"
      />
      {unread ? (
        <View pointerEvents="none" testID="feed-notifications-bell-dot" style={[bellDot, { backgroundColor: colors.accentMark }]} />
      ) : null}
    </View>
  );
}
const bellDot = { position: 'absolute', top: 9, right: 9, width: 8, height: 8, borderRadius: 4 } as const;

/**
 * The Feed tab's dot (FinalFeed #13): the reader left while the Feed was still
 * empty, and its first stories landed while they were elsewhere. Keyed on the
 * candidate pool (the store, which fills without focus), not on the list,
 * which ingests only while active. Cleared on opening the tab. Counted only
 * while the tab is unfocused, so the Feed's own render pays nothing.
 */
function useFeedTabDot(): void {
  const focused = useIsFocused();
  const suggestions = useForYouSuggestions();
  const emptyAtLeave = useRef<boolean | null>(null);
  useEffect(() => {
    if (!focused) return;
    setTabDot('feed', false);
    emptyAtLeave.current = null;
  }, [focused]);
  useEffect(() => {
    if (focused) return;
    const empty =
      buildFeedList(suggestions, NO_EXCLUSIONS, Date.now(), null, { includeReasonPending: true }).length === 0;
    if (emptyAtLeave.current === null) emptyAtLeave.current = empty;
    else if (emptyAtLeave.current && !empty) setTabDot('feed', true);
  }, [focused, suggestions]);
}

export function FeedPages() {
  useFeedTabDot();
  const { t } = useTranslation();
  const order = usePageOrder('feed');
  const pills: PagePill[] = useMemo(
    () =>
      order.map((id) => ({
        id,
        label: t(PAGE_META[id].labelKey),
        // Feed's own pill has no dot: no on-device "new since seen" signal
        // exists for it outside the list (the tab dot covers its first stories).
        useDot: id === 'stories' ? useStoriesDot : undefined,
      })),
    [order, t],
  );

  const renderPage = useCallback(({ pageId, active, header }: PageRenderProps) => {
    switch (pageId) {
      case 'feed':
        return <FeedPage active={active} header={header} />;
      case 'stories':
        return (
          <TrackedStoriesScreen
            active={active}
            scrollHandler={header.scrollHandler}
            headerHeight={header.headerHeight}
          />
        );
      default:
        return null;
    }
  }, [t]);

  // The scoring progress along the header's bottom edge, the Feed page's only
  // (it fades out with the swipe to Stories and Notifications).
  const feedIndex = Math.max(0, pills.findIndex((p) => p.id === 'feed'));
  const headerEdge = useMemo(() => <FeedHeaderProgress pageIndex={feedIndex} />, [feedIndex]);

  return (
    <View style={{ flex: 1 }}>
      <TabPages
        tab="feed"
        pages={pills}
        renderPage={renderPage}
        headerEdge={headerEdge}
        trailing={<NotificationsBell />}
        testID="feed-pages"
      />
    </View>
  );
}

export default FeedPages;
