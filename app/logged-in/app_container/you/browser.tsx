import TabStackScreen from '@/components/custom/nav/TabStackScreen';
import BrowserSettingsScreen from '@/components/custom/config-mera/BrowserSettingsScreen';
import { router } from 'expo-router';

export default function BrowserSettingsScreenRoute() {
  return (
    <TabStackScreen surface="settings:browser">
      <BrowserSettingsScreen onBack={() => router.back()} />
    </TabStackScreen>
  );
}
