// The Feed page: FeedScreen, kept mounted in the pager (PAGE_META.feed).

import type { PageHeaderBinding } from '@/components/custom/nav/types';
import React, { useEffect } from 'react';
import { useIsFocused } from 'expo-router';
import { resetStatusCard } from '@/components/custom/for-you/feed-status-card';

import FeedScreen from './FeedScreen';

interface FeedPageProps {
  readonly active: boolean;
  readonly header: PageHeaderBinding;
}

const FeedPage: React.FC<FeedPageProps> = ({ active, header }) => {
  // Leaving the Feed page drops a card the status icon asked for.
  const focused = useIsFocused();
  useEffect(() => {
    if (!(active && focused)) resetStatusCard();
  }, [active, focused]);

  return <FeedScreen active={active} header={header} />;
};

export default FeedPage;
