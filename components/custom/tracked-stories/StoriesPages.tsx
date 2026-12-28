// The Stories tab: one page (`stories`) under the heading "Stories", no
// track. The followed stories are TrackedStoriesScreen exactly as before.

import TabPages from '@/components/custom/nav/TabPages';
import type { PagePill, PageRenderProps } from '@/components/custom/nav/types';
import React, { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import TrackedStoriesScreen from './TrackedStoriesScreen';

export function StoriesPages() {
  const { t } = useTranslation();
  const title = t('nav.page.stories');
  const pills: PagePill[] = useMemo(() => [{ id: 'stories', label: title }], [title]);
  const renderPage = useCallback(
    ({ active, header }: PageRenderProps) => (
      <TrackedStoriesScreen active={active} scrollHandler={header.scrollHandler} headerHeight={header.headerHeight} />
    ),
    [],
  );
  return <TabPages tab="stories" pages={pills} title={title} renderPage={renderPage} testID="stories-pages" />;
}

export default StoriesPages;
