// The Sectioned view's section (owner): the title and the "View all N stories" pill open the fact's
// list, each preview row opens its own article, and the rows sit in the section's one card with no
// strokes. Native edges (router, reanimated, scroll plumbing) are faked.
import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { currentColors } from '@/lib/theme/tokens';
import React from 'react';
import DashboardSectionsFeed from '@/components/custom/for-you/DashboardSectionsFeed';
import type { FactRow } from '@/lib/stores/fact-rows-selector';
import { initI18nEn } from '@/test/helpers';

const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const R = jest.requireActual('react');
  // Link's asChild contract: the child gets onPress = ours, then the push.
  const Link = ({ href, onPress, children }: { href: unknown; onPress?: (e: unknown) => void; children: React.ReactElement }) =>
    R.cloneElement(R.Children.only(children), {
      onPress: (e: unknown) => {
        onPress?.(e);
        mockPush(href);
      },
    });
  Link.AppleZoom = ({ children, ...rest }: { children: React.ReactElement }) => R.cloneElement(children, rest);
  return { Link, router: { push: (a: unknown) => mockPush(a) } };
});

jest.mock('react-native-reanimated', () => {
  const { View, FlatList } = require('react-native');
  const { useRef } = require('react');
  return {
    __esModule: true,
    default: { View, FlatList, createAnimatedComponent: (C: unknown) => C },
    Easing: require('react-native').Easing,
    useSharedValue: (v: unknown) => useRef({ value: v }).current,
    useAnimatedStyle: (fn: () => unknown) => fn(),
    useAnimatedScrollHandler: () => () => {},
    useComposedEventHandler: () => () => {},
    useReducedMotion: () => false,
    withTiming: (v: unknown) => v,
    runOnJS: (f: unknown) => f,
  };
});
jest.mock('@/components/custom/nav/page-scroll', () => ({ usePageScrollTarget: () => {} }));
jest.mock('@/components/custom/feed/use-anchor-past-header', () => ({
  useAnchorPastHeader: () => ({ pastHeader: false, onListHeaderLayout: () => {}, anchorHandler: () => {} }),
}));
jest.mock('@/lib/navigation/tab-bar', () => ({ useListEndClearance: () => 0 }));
jest.mock('@/components/custom/TranslatableDynamic', () => {
  const { Text } = require('react-native');
  return { __esModule: true, default: ({ text }: { text: string }) => <Text>{text}</Text> };
});

beforeAll(initI18nEn);
beforeEach(() => {
  mockPush.mockClear();
  mockOpenArticle.mockClear();
});

const group = (id: string) =>
  ({
    data: {
      _id: id,
      articleId: id,
      title_en: `Headline ${id}`,
      publication_name: 'Harbour Daily',
      language_code: 'en',
      relevance: 0.5,
    },
    members: [],
    rawScore: null,
    bucket: 'high',
    pubDateMs: 0,
  }) as never;

const row = (factId: string, n: number) =>
  ({ factId, statement: `Fact ${factId}`, groups: Array.from({ length: n }, (_, i) => group(`${factId}-${i}`)) }) as unknown as FactRow;

const mockOpenArticle = jest.fn();
const renderFeed = (rows: FactRow[], footer?: React.ReactElement) =>
  render(
    <DashboardSectionsFeed
      ListFooterComponent={footer}
      rows={rows}
      openedIds={new Set()}
      sortSnapshot={{ cardStates: {}, openedArticleIds: new Set() }}
      onOpenedByLink={mockOpenArticle}
      scrollHandler={(() => {}) as never}
      headerHeight={0}
    />,
  );

describe('Sectioned view section', () => {
  const factList = { pathname: '/logged-in/app_container/feed/interest', params: { factId: 'f1', statement: 'Fact f1' } };

  it('the View all pill, on the accent fill, opens the fact list', async () => {
    const { getByTestId } = await renderFeed([row('f1', 5)]);
    const open = getByTestId('section-open-f1');
    expect(open.props.accessibilityLabel).toBe('Fact f1, View all 5 stories');
    expect(StyleSheet.flatten(open.props.style)).toMatchObject({ backgroundColor: currentColors().accent });
    fireEvent.press(open);
    expect(mockPush).toHaveBeenCalledWith(factList);
  });

  it('the title opens the fact list too', async () => {
    const { getByTestId } = await renderFeed([row('f1', 5)]);
    fireEvent.press(getByTestId('section-title-f1'));
    expect(mockPush).toHaveBeenCalledWith(factList);
  });

  it('a preview row pushes its own suggestion once and runs the bookkeeping once, not the fact list', async () => {
    const { getAllByTestId, queryByTestId } = await renderFeed([row('f1', 5)]);
    const rows = getAllByTestId('section-preview-row');
    expect(rows).toHaveLength(3);
    fireEvent.press(rows[1]);
    expect(mockOpenArticle).toHaveBeenCalledWith(expect.objectContaining({ _id: 'f1-1' }));
    expect(mockOpenArticle).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/logged-in/suggestion-detail',
      params: { articleSuggestionId: 'f1-1' },
    });
    expect(queryByTestId('compact-card-more')).toBeNull();
  });

  it('one story reads View 1 story, and no stacked edge is drawn', async () => {
    const { getByTestId, queryByTestId } = await renderFeed([row('f1', 1)]);
    expect(getByTestId('section-open-f1').props.accessibilityLabel).toBe('Fact f1, View 1 story');
    expect(queryByTestId('section-stack-edge', { includeHiddenElements: true })).toBeNull();
  });
});

describe('after the last section', () => {
  const footer = <Text testID="sectioned-add-fact">Add a fact</Text>;

  it('the footer row (+ Add a fact) follows the sections', async () => {
    const { getByTestId } = await renderFeed([row('f1', 2)], footer);
    expect(getByTestId('sectioned-add-fact')).toBeTruthy();
  });

  it('an empty list has no footer row: the empty chain speaks there', async () => {
    const { queryByTestId } = await renderFeed([], footer);
    expect(queryByTestId('sectioned-add-fact')).toBeNull();
  });
});
