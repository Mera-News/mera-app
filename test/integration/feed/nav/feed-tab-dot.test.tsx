// The For you tab's dot: the reader left while the Feed was empty and its first stories landed
// while they were elsewhere. A screen pushed inside the For you tab (Profile's Facts) is not away.
import { act, renderHook } from '@testing-library/react-native';

import { useCurrentSurfaceStore, reportSurface, resetCurrentSurface } from '@/components/custom/nav/current-surface';
import { useFeedTabDot } from '@/components/custom/feed/FeedPages';

let mockFocused = true;
let mockSuggestions: unknown[] = [];
jest.mock('expo-router', () => ({ useIsFocused: () => mockFocused, useFocusEffect: () => undefined }));
jest.mock('@/lib/stores/selectors', () => ({ useForYouSuggestions: () => mockSuggestions }));
jest.mock('@/lib/stores/feed-list-selector', () => ({ buildFeedList: (s: unknown[]) => s }));
jest.mock('@/components/custom/feed/FeedPage', () => () => null);
jest.mock('@/components/custom/feed/FeedHeaderProgress', () => () => null);
jest.mock('@/components/custom/you/ProfileHub', () => () => null);
jest.mock('@/components/custom/nav/TabPages', () => () => null);

const feedDot = () => useCurrentSurfaceStore.getState().tabDots.feed;

beforeEach(() => {
  resetCurrentSurface();
  mockFocused = true;
  mockSuggestions = [];
});

it('lights when the first stories land while the reader is in another tab', async () => {
  const { rerender } = await renderHook(() => useFeedTabDot());
  mockFocused = false;
  await act(async () => reportSurface('world'));
  await rerender({});
  mockSuggestions = [{ _id: 'a' }];
  await rerender({});
  expect(feedDot()).toBe(true);
});

it('stays off when the first stories land while a Profile screen is pushed in the For you tab', async () => {
  const { rerender } = await renderHook(() => useFeedTabDot());
  mockFocused = false;
  await act(async () => reportSurface('facts'));
  await rerender({});
  mockSuggestions = [{ _id: 'a' }];
  await rerender({});
  expect(feedDot()).toBe(false);
});
