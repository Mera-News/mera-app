// The Stories tab: one page (`stories`) under the heading "Stories", no
// track, with news search at its end. The followed stories are TrackedStoriesScreen exactly as before.

import { SearchButton } from '@/components/custom/nav/PageStrip';
import TabPages from '@/components/custom/nav/TabPages';
import type { PagePill, PageRenderProps } from '@/components/custom/nav/types';
import { router } from 'expo-router';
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
  // A root push, so this tab stays mounted underneath and Cancel lands where it was.
  const search = <SearchButton onPress={() => router.push('/logged-in/search')} />;
  return <TabPages tab="stories" pages={pills} title={title} trailing={search} renderPage={renderPage} testID="stories-pages" />;
}

export default StoriesPages;
