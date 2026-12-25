// The Show chip at the end of the Feed bar: the look of the fact page's filter, "All 68". It lives in
// the page, so the pager carries it; away from the Feed it takes no touch.

import InlineChoiceChip from '@/components/custom/nav/InlineChoiceChip';
import { useCurrentSurface } from '@/components/custom/nav/current-surface';
import { formatCount } from '@/lib/algorithms/format-count';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { FEED_SHOW_LABEL_KEY, type FeedShow, setFeedShow, useFeedShow, useFeedShowCounts } from './feed-view-prefs';
import { formatShowCount, offeredShows } from './not-read-tail';

const FeedShowChip: React.FC = () => {
  const { t } = useTranslation();
  const appLanguage = useAppLanguage();
  const show = useFeedShow();
  // Each option's card count, live from the list (none until it has published them).
  const counts = useFeedShowCounts();
  const onFeed = useCurrentSurface() === 'feed';
  const nameOf = (o: FeedShow) => t(FEED_SHOW_LABEL_KEY[o]);
  const numberOf = (o: FeedShow) => {
    const c = counts?.[o];
    return c ? formatShowCount(c, (n) => formatCount(n, appLanguage)) : null;
  };
  return (
    <View
      pointerEvents={onFeed ? 'box-none' : 'none'}
      accessibilityElementsHidden={!onFeed}
      importantForAccessibility={onFeed ? 'auto' : 'no-hide-descendants'}
      testID="feed-show-slot"
    >
      <InlineChoiceChip<FeedShow>
        testID="feed-show"
        rowRole="radio"
        // Discarded shows only at the end of the Feed, never as a Show option.
        options={offeredShows(counts, show).filter((o) => o !== 'discarded')}
        value={show}
        labelOf={(o) => {
          const n = numberOf(o);
          return n === null ? nameOf(o) : `${nameOf(o)} ${n}`;
        }}
        // The chip speaks the chosen value's label, so that one says "Showing ...".
        a11yLabelOf={(o) => {
          if (o === show) return t('feed.show.a11y', { show: nameOf(o) });
          const n = numberOf(o);
          return n === null ? nameOf(o) : t('feed.show.optionA11y', { show: nameOf(o), count: counts![o]!.n, formatted: n });
        }}
        onChange={setFeedShow}
      />
    </View>
  );
};

export default FeedShowChip;
