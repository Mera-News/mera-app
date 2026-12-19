import MeraAiRouteGate from '@/components/custom/for-you/locked/MeraAiRouteGate';
import TabStackScreen from '@/components/custom/nav/TabStackScreen';
import FactsScreen from '@/components/custom/facts/FactsScreen';
import { router } from 'expo-router';

export default function FactsScreenRoute() {
  return (
    <MeraAiRouteGate>
      <TabStackScreen surface="facts" backdrop testID="facts-screen">
        <FactsScreen onBack={() => router.back()} />
      </TabStackScreen>
    </MeraAiRouteGate>
  );
}
