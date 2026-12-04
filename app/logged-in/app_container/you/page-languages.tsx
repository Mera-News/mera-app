import TabStackScreen from '@/components/custom/nav/TabStackScreen';
import PageLanguagesScreen from '@/components/custom/config-mera/PageLanguagesScreen';
import { router } from 'expo-router';

export default function PageLanguagesScreenRoute() {
  return (
    <TabStackScreen surface="settings:page-languages">
      <PageLanguagesScreen onBack={() => router.back()} />
    </TabStackScreen>
  );
}
