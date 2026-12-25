// The Show chip at the end of the Feed bar: the look of the fact page's filter, without its number.
// It lives in the page, so the pager carries it; away from the Feed it takes no touch.

import InlineChoiceChip from '@/components/custom/nav/InlineChoiceChip';
import { useCurrentSurface } from '@/components/custom/nav/current-surface';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { FEED_SHOW_LABEL_KEY, type FeedShow, setFeedShow, useFeedShow, useFeedShowCounts } from './feed-view-prefs';
import { offeredShows } from './not-read-tail';

const FeedShowChip: React.FC = () => {
  const { t } = useTranslation();
  const show = useFeedShow();
  // Live from the list: whether "Not read by Mera" is offered. No option shows a number.
  const counts = useFeedShowCounts();
  const onFeed = useCurrentSurface() === 'feed';
  const nameOf = (o: FeedShow) => t(FEED_SHOW_LABEL_KEY[o]);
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
        labelOf={nameOf}
        // The chip speaks the chosen value's label, so that one says "Showing ...".
        a11yLabelOf={(o) => (o === show ? t('feed.show.a11y', { show: nameOf(o) }) : nameOf(o))}
        onChange={setFeedShow}
      />
    </View>
  );
};

export default FeedShowChip;
