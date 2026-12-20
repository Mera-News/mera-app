// One fact, inside the For you tab's stack (Profile > Facts > a fact). `from="you"`: opened from Profile.
// While Mera AI is off the route sends the reader back to For you (the locked screen).
import ErrorBoundary from '@/components/custom/ErrorBoundary';
import { FullScreenErrorFallback } from '@/components/custom/ErrorFallback';
import FactPage from '@/components/custom/facts/FactPage';
import MeraAiRouteGate from '@/components/custom/for-you/locked/MeraAiRouteGate';
import TabStackScreen from '@/components/custom/nav/TabStackScreen';
import { useLocalSearchParams } from 'expo-router';

export default function FactRoute() {
  const { factId, statement } = useLocalSearchParams<{ factId?: string; statement?: string }>();
  return (
    <MeraAiRouteGate>
      <TabStackScreen surface="facts" testID="fact-page">
        <ErrorBoundary level="screen" FallbackComponent={FullScreenErrorFallback}>
          <FactPage factId={factId ?? ''} statement={statement ?? ''} from="you" />
        </ErrorBoundary>
      </TabStackScreen>
    </MeraAiRouteGate>
  );
}
