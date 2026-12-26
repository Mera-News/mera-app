// Library > Inbox: the pill's dot shows while a notice is unread, and the Notification settings row
// closes the page in both its empty and its listed states and opens Settings > Notifications.
import { act, fireEvent, render } from '@testing-library/react-native';
import React from 'react';
import { BehaviorSubject } from 'rxjs';

import LibraryPages from '@/components/custom/library/LibraryPages';
import NotificationsScreen from '@/components/custom/notifications/NotificationsScreen';

const mockUnread = new BehaviorSubject(0);
const mockAll = new BehaviorSubject<unknown[]>([]);
const mockNavigate = jest.fn();
jest.mock('@/lib/database/services/notification-service', () => ({
  observeUnreadCount: () => mockUnread,
  observeAll: () => mockAll,
  markAllRead: jest.fn(async () => undefined),
}));
jest.mock('@/components/custom/nav/navigate-to-page', () => ({
  navigateToTabScreen: (...a: unknown[]) => mockNavigate(...a),
}));
jest.mock('@/components/custom/notifications/HygieneSuggestionCard', () => ({
  HygieneSuggestionCard: () => null,
  useHygieneSuggestions: () => ({ items: [], actingId: null, accept: jest.fn(), dismiss: jest.fn() }),
}));
jest.mock('@/components/custom/notifications/NotificationRow', () => {
  const { Text } = require('react-native');
  return function MockRow({ n }: { n: { id: string } }) {
    return <Text testID={`row-${n.id}`}>{n.id}</Text>;
  };
});
jest.mock('@/components/custom/nav/page-scroll', () => ({ usePageScrollTarget: () => undefined }));
jest.mock('@/components/custom/nav/use-tracked-scroll', () => ({
  useTrackedScroll: () => ({ onScroll: () => undefined, getOffset: () => 0 }),
}));
jest.mock('@/lib/navigation/tab-bar', () => ({ useListEndClearance: () => 0 }));
jest.mock('@/lib/motion-gate', () => ({ useMotionAllowed: () => false }));
jest.mock('@/lib/stores/fact-checks-store', () => ({ useChecksUnseen: () => false, watchFactChecks: () => () => undefined }));
jest.mock('@/components/custom/fact-checks/FactChecksPanel', () => () => null);
jest.mock('@/components/custom/saved-suggestions/SavedSuggestionsScreen', () => () => null);
jest.mock('@/components/custom/library/StatsPage', () => () => null);
// TabPages faked: each pill's dot hook runs as TabPages would, and the Inbox page renders.
jest.mock('@/components/custom/nav/TabPages', () => {
  const { Text, View } = require('react-native');
  function Dot({ pill }: { pill: { id: string; useDot?: () => { visible: boolean } } }) {
    const dot = pill.useDot?.();
    return dot?.visible ? <Text testID={`pill-dot-${pill.id}`}>•</Text> : null;
  }
  return function MockTabPages({ pages, renderPage }: { pages: { id: string }[]; renderPage: (p: unknown) => React.ReactNode }) {
    return (
    <View>
      {pages.map((p) => <Dot key={p.id} pill={p} />)}
      {renderPage({ pageId: 'notifications', active: false, header: { scrollHandler: () => undefined, headerHeight: 0 } })}
    </View>
    );
  };
});

const header = { scrollHandler: () => undefined, headerHeight: 0 } as never;

beforeEach(() => {
  mockNavigate.mockClear();
  mockUnread.next(0);
  mockAll.next([]);
});

it('shows the Inbox pill dot only while a notice is unread', async () => {
  const screen = await render(<LibraryPages />);
  expect(screen.queryByTestId('pill-dot-notifications')).toBeNull();
  expect(screen.getByTestId('notifications-list')).toBeTruthy();
  await act(async () => mockUnread.next(2));
  expect(screen.getByTestId('pill-dot-notifications')).toBeTruthy();
  await act(async () => mockUnread.next(0));
  expect(screen.queryByTestId('pill-dot-notifications')).toBeNull();
});

it('ends the empty inbox with the Notification settings row, which opens Settings > Notifications', async () => {
  const screen = await render(<NotificationsScreen header={header} active={false} />);
  expect(screen.getByTestId('notifications-empty')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('notifications-settings-row'));
  expect(mockNavigate).toHaveBeenCalledWith('you', 'notifications');
});

it('keeps the Notification settings row under listed notices', async () => {
  mockAll.next([{ id: 'n1', type: 'fact_check_done', status: 'read' }]);
  const screen = await render(<NotificationsScreen header={header} active={false} />);
  expect(screen.getByTestId('row-n1')).toBeTruthy();
  expect(screen.queryByTestId('notifications-empty')).toBeNull();
  await fireEvent.press(screen.getByTestId('notifications-settings-row'));
  expect(mockNavigate).toHaveBeenCalledWith('you', 'notifications');
});
