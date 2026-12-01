// Notifications, a standalone screen in the Feed tab's stack (owner): the bell in the Feed header pushes
// it in from the right. The inbox itself is NotificationsScreen; this route gives it a back header.
import DrillDownHeader from '@/components/custom/config-panel/DrillDownHeader';
import { PAGE_META } from '@/components/custom/nav/page-registry';
import TabStackScreen from '@/components/custom/nav/TabStackScreen';
import type { PageHeaderBinding } from '@/components/custom/nav/types';
import NotificationsScreen from '@/components/custom/notifications/NotificationsScreen';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';

export default function NotificationsRoute() {
  const { t } = useTranslation();
  const scrollHandler = useAnimatedScrollHandler({});
  const hidden = useSharedValue(0);
  // No collapsing tab header here: the back header sits above the list, so the list starts at 0.
  const header: PageHeaderBinding = useMemo(() => ({ scrollHandler, headerHeight: 0, hidden, reveal: () => {} }), [scrollHandler, hidden]);
  return (
    <TabStackScreen surface="notifications" backdrop testID="notifications-screen">
      <DrillDownHeader title={t(PAGE_META.notifications.labelKey)} onBack={() => router.back()} />
      <NotificationsScreen header={header} active />
    </TabStackScreen>
  );
}
