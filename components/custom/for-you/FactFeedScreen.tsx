// Setup's preview of one fact's news (onboarding/parts/NewsPage): the fact page's cards as a plain
// list. No header, no visit, no card actions; a card tap never navigates.
import { useReadSnapshot } from '@/components/custom/feed/use-read-snapshot';
import { useSessionGeoLanguageContext, withLiveMutes } from '@/components/custom/feed/use-session-geo-context';
import { useSectionSnapshots } from '@/components/custom/for-you/use-section-snapshots';
import { useFactStories } from '@/components/custom/for-you/useFactStories';
import { Box } from '@/components/ui/box';
import { Text } from '@/components/ui/text';
import { useCollapsibleHeader } from '@/lib/hooks/use-collapsible-header';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { DEFAULT_HARNESS_CONFIG } from '@/lib/news-harness/core/config';
import { buildFactRows } from '@/lib/stores/fact-rows-selector';
import { useOpenedStoriesStore } from '@/lib/stores/opened-stories-store';
import { useForYouSuggestions } from '@/lib/stores/selectors';
import { useUserGeoLanguageContext } from '@/lib/user-context/user-geo-language-context';
import { notifyScrollTick } from '@/lib/visibility-tick';
import React, { useEffect, useMemo } from 'react';
import Animated from 'react-native-reanimated';

interface FactFeedScreenProps {
  factId: string;
  statement: string;
  onPreviewPress: () => void;
  /** What the list shows while it has no story (the host's own waiting state). */
  previewEmpty?: React.ReactElement | null;
  previewFooter?: React.ReactElement | null;
  /** How many stories the list shows, so the host can tell its waiting state from a list. */
  onPreviewCount?: (count: number) => void;
  /** The list's bottom padding (the host's own floating controls). */
  bottomClearance?: number;
}

const FactFeedScreen: React.FC<FactFeedScreenProps> = ({
  factId,
  onPreviewPress,
  previewEmpty,
  previewFooter,
  onPreviewCount,
  bottomClearance,
}) => {
  // Its own pass, not useFactRows: the preview must list what arrives at once, with no load in between.
  const suggestions = useForYouSuggestions();
  const openedIds = useOpenedStoriesStore((s) => s.ids);
  useEffect(() => {
    void useOpenedStoriesStore.getState().hydrate();
  }, []);
  const snapshots = useSectionSnapshots('FactFeedScreen');
  const liveCtx = useUserGeoLanguageContext();
  const heldCtx = useSessionGeoLanguageContext(liveCtx, factId);
  const geoCtx = useMemo(() => withLiveMutes(heldCtx, liveCtx), [heldCtx, liveCtx]);
  const readSnapshot = useReadSnapshot(suggestions, openedIds);
  const row = useMemo(
    () =>
      snapshots
        ? buildFactRows(suggestions, snapshots, openedIds, Date.now(), DEFAULT_HARNESS_CONFIG, geoCtx, null, readSnapshot, {
            includeReasonPending: true,
            includeUnscored: true,
            withDiscarded: true,
          }).rows.find((r) => r.factId === factId)
        : undefined,
    [snapshots, suggestions, openedIds, geoCtx, readSnapshot, factId],
  );
  const { groups, items, renderItem, holdLine } = useFactStories({ factId, row, onPreviewPress });
  const { scrollHandler } = useCollapsibleHeader();
  const listEndClearance = useListEndClearance();
  const hasMainRows = items.some((it) => it.kind === 'group');

  useEffect(() => {
    onPreviewCount?.(groups.length);
  }, [onPreviewCount, groups.length]);

  return (
    <Box className="flex-1">
      <Animated.FlatList
        data={items}
        keyExtractor={(it) => it.key}
        renderItem={({ item }) => renderItem(item)}
        ListHeaderComponent={
          holdLine || (!hasMainRows && items.length > 0 && previewEmpty) ? (
            <>
              {holdLine ? (
                <Text size="sm" className="text-ink-2 pb-3" testID="fact-feed-hold-line">
                  {holdLine}
                </Text>
              ) : null}
              {/* Every story discarded: the empty line still shows, above the Discarded section. */}
              {!hasMainRows && items.length > 0 ? previewEmpty : null}
            </>
          ) : undefined
        }
        // The empty state fills the list's place (flexGrow).
        contentContainerStyle={{
          paddingHorizontal: 12,
          paddingTop: 16,
          paddingBottom: bottomClearance ?? listEndClearance,
          flexGrow: 1,
        }}
        showsVerticalScrollIndicator={false}
        // Rows below the first screen ask for their translation only when a tick finds them on screen.
        onScroll={scrollHandler}
        onContentSizeChange={notifyScrollTick}
        scrollEventThrottle={16}
        ListEmptyComponent={previewEmpty ?? undefined}
        ListFooterComponent={previewFooter ?? undefined}
      />
    </Box>
  );
};

export default FactFeedScreen;
