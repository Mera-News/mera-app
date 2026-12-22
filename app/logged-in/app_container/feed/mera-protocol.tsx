import TabStackScreen from '@/components/custom/nav/TabStackScreen';
import MeraProtocolSettingsScreen from '@/components/custom/config-mera/MeraProtocolSettingsScreen';
import { router } from 'expo-router';

// The same screen as Settings', pushed in the For You tab for the locked page's link.
export default function FeedMeraProtocolRoute() {
  return (
    <TabStackScreen surface="settings:mera-protocol">
      <MeraProtocolSettingsScreen onBack={() => router.back()} />
    </TabStackScreen>
  );
}
