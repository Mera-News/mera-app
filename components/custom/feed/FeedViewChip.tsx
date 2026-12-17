// The Feed page's View chip (owner): on the counts card's collapsed row, right
// side, icon-only (the chosen style's glyph and ⌄; its menu titled "View",
// hanging from the chip's trailing edge). It lives in the page, so the pager
// carries it; away from the Feed it takes no touch.
// The Feed tab has no status icon; the counts card's Mera mark says when Mera
// is working.

import InlineChoiceChip from '@/components/custom/nav/InlineChoiceChip';
import { formatCount } from '@/lib/algorithms/format-count';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useCurrentSurface } from '@/components/custom/nav/current-surface';
import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  FEED_SHOW_LABEL_KEY,
  type FeedShow,
  type FeedView,
  setFeedShow,
  setFeedView,
  useFeedShow,
  useFeedShowCounts,
  useFeedView,
} from './feed-view-prefs';
import { formatShowCount, offeredShows } from './not-read-tail';

const VIEWS: readonly FeedView[] = ['continuous', 'sectioned'];
/** The style glyphs, distinct at chip size: one card in a running stream
 *  (`view-day`) for Continuous; blocks of different sizes, grouped
 *  (`dashboard`), for Sectioned. The menu rows use the same pair. */
const VIEW_ICON = { continuous: 'view-day', sectioned: 'dashboard' } as const;
const iconOf = (v: FeedView) => VIEW_ICON[v];

const FeedViewChip: React.FC = () => {
  const { t } = useTranslation();
  const appLanguage = useAppLanguage();
  const view = useFeedView();
  const show = useFeedShow();
  // Each option's card count, live from the Continuous list (none while it
  // is not mounted).
  const counts = useFeedShowCounts();
  const onFeed = useCurrentSurface() === 'feed';
  const labelOf = useCallback(
    (v: FeedView) => (v === 'sectioned' ? t('feed.view.sectioned') : t('feed.view.continuous')),
    [t],
  );
  const showLabel = useCallback((o: string) => t(FEED_SHOW_LABEL_KEY[o as FeedShow]), [t]);
  const showCount = useCallback(
    (o: string) => {
      const c = counts?.[o as FeedShow];
      return c ? formatShowCount(c, (n) => formatCount(n, appLanguage)) : undefined;
    },
    [counts, appLanguage],
  );
  const showA11y = useCallback(
    (o: string) => {
      const c = counts?.[o as FeedShow];
      const formatted = showCount(o);
      return c && formatted
        ? t('feed.show.optionA11y', { show: showLabel(o), count: c.n, formatted })
        : showLabel(o);
    },
    [counts, showCount, showLabel, t],
  );
  const sectioned = view === 'sectioned';
  const marker = !sectioned && show !== 'all';
  return (
    <View
      pointerEvents={onFeed ? 'box-none' : 'none'}
      accessibilityElementsHidden={!onFeed}
      importantForAccessibility={onFeed ? 'auto' : 'no-hide-descendants'}
      testID="feed-view-chip-slot"
    >
      <InlineChoiceChip
        options={VIEWS}
        value={view}
        labelOf={labelOf}
        a11yLabelOf={(v) => t('feed.view.a11y', { view: labelOf(v) })}
        onChange={setFeedView}
        iconOf={iconOf}
        menuTitle={t('feed.view.title')}
        menuAlign="trailing"
        testID="feed-view-chip"
        rowRole="radio"
        marker={marker}
        a11ySuffix={marker ? `, ${t('feed.show.a11y', { show: showLabel(show) })}` : ''}
        sections={[
          {
            title: t('feed.show.title'),
            // Discarded shows only at the end of the Feed, never as a Show option.
            options: offeredShows(counts, show).filter((o) => o !== 'discarded'),
            value: show,
            labelOf: showLabel,
            a11yLabelOf: showA11y,
            countOf: showCount,
            onChange: (o) => setFeedShow(o as FeedShow),
            testID: 'feed-show',
            disabled: sectioned,
            note: sectioned ? t('feed.show.sectionedNote') : undefined,
          },
        ]}
      />
    </View>
  );
};

export default FeedViewChip;
