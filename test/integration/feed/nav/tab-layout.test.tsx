// The five-tab shell (app_container/_layout.tsx): trigger order IS the tab order and the
// initial tab (expo-router lists declared screens first, in order), and each tab item carries
// its own accessibility label, which is the only thing VoiceOver and TalkBack read.
import { act, render } from '@testing-library/react-native';
import type React from 'react';

type TriggerProps = Record<string, unknown> & { name: string };
const mockTriggers: TriggerProps[] = [];
const mockBar: { hidden?: boolean } = {};

jest.mock('expo-router/native-tabs', () => {
  const Trigger = (props: TriggerProps & { children?: React.ReactNode }) => {
    const { children: _children, ...rest } = props;
    mockTriggers.push(rest as TriggerProps);
    return null;
  };
  Trigger.Badge = function Badge() { return null; };
  Trigger.Icon = function Icon() { return null; };
  Trigger.Label = function Label() { return null; };
  Trigger.VectorIcon = function VectorIcon() { return null; };
  const NativeTabs = ({ children, hidden }: { children: React.ReactNode; hidden?: boolean }) => {
    mockBar.hidden = hidden;
    return children;
  };
  NativeTabs.Trigger = Trigger;
  return { NativeTabs };
});
jest.mock('@expo/vector-icons', () => ({ MaterialIcons: () => null }));
jest.mock('@/components/custom/ModelDownloadBanner', () => () => null);
jest.mock('@/components/custom/cards/use-starred-publications-sync', () => ({ useStarredPublicationsSync: () => {} }));
let mockUnread = 0;
let mockStoriesNew = false;
jest.mock('@/lib/database/services/notification-service', () => ({ observeUnreadCount: () => require('rxjs').of(mockUnread) }));
jest.mock('@/components/custom/tracked-stories/use-stories-dot', () => ({ useStoriesDot: () => mockStoriesNew }));
jest.mock('@/lib/stores/fact-checks-store', () => ({ useChecksUnseen: () => false }));

import * as TabLayout from '@/app/logged-in/app_container/_layout';
import { setTabDot } from '@/components/custom/nav/current-surface';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { initI18nEn } from '@/test/helpers';

const AppLayout = TabLayout.default;

function lastRender(): TriggerProps[] {
  return mockTriggers.slice(-5);
}

beforeAll(async () => {
  await initI18nEn();
});

beforeEach(() => {
  mockTriggers.length = 0;
  mockUnread = 0;
  mockStoriesNew = false;
  useSubscriptionStore.getState().reset();
  for (const tab of ['feed', 'stories', 'world', 'library', 'you'] as const) setTabDot(tab, false);
});

it('declares For you, Stories, Explore, Library, Settings in that order, For you first, with no anchor override', async () => {
  await render(<AppLayout />);
  expect(lastRender().map((t) => t.name)).toEqual(['feed', 'stories', 'world', 'library', 'you']);
  expect((TabLayout as Record<string, unknown>).unstable_settings).toBeUndefined();
});

const names = () => lastRender().map((t) => t.name);
const FREE = ['stories', 'world', 'feed', 'library', 'you'];

it('opens a Free reader on Stories: Stories, Explore, For you, Library, Settings', async () => {
  useSubscriptionStore.setState({ serverTier: 'none' });
  await render(<AppLayout />);
  expect(names()).toEqual(FREE);
});

it.each(['individual', null])('keeps For you first for server tier %s', async (serverTier) => {
  useSubscriptionStore.setState({ serverTier });
  await render(<AppLayout />);
  expect(names()).toEqual(['feed', 'stories', 'world', 'library', 'you']);
});

it('never reorders while mounted when access flips', async () => {
  useSubscriptionStore.setState({ serverTier: 'none' });
  await render(<AppLayout />);
  mockTriggers.length = 0;
  await act(() => useSubscriptionStore.setState({ serverTier: 'individual' }));
  await act(() => setTabDot('world', true));
  expect(names()).toEqual(FREE);
});

it('gives every tab item its name as the label, and says when it has a dot', async () => {
  await render(<AppLayout />);
  expect(lastRender().map((t) => t.accessibilityLabel)).toEqual(['For you', 'Stories', 'Explore', 'Library', 'Settings']);

  await act(() => setTabDot('world', true));
  expect(lastRender().map((t) => t.accessibilityLabel)).toEqual([
    'For you',
    'Stories',
    'Explore, new updates',
    'Library',
    'Settings',
  ]);
});

it('lights Library, not For you, for an unread notice, and Stories for a story update', async () => {
  mockUnread = 1;
  mockStoriesNew = true;
  await render(<AppLayout />);
  expect(lastRender().map((t) => t.accessibilityLabel)).toEqual([
    'For you',
    'Stories, new updates',
    'Explore',
    'Library, new updates',
    'Settings',
  ]);
});

it('takes the native tab bar away while the chat panel is on screen, motion included', async () => {
  await render(<AppLayout />);
  expect(mockBar.hidden).toBe(false);

  await act(() => useFloatingChatStore.getState().setChatShown(true));
  expect(mockBar.hidden).toBe(true);

  await act(() => useFloatingChatStore.getState().setChatShown(false));
  expect(mockBar.hidden).toBe(false);
});

it('leaves the re-tap to JS and keeps the native pop to root', async () => {
  await render(<AppLayout />);
  for (const t of lastRender()) {
    expect(t.disableScrollToTop).toBe(true);
    expect(t.disablePopToTop).toBeUndefined();
    expect(t.unstable_nativeProps).toBeUndefined();
  }
});
