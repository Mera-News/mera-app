// One fact's page, inside the For you tab's stack.
import ErrorBoundary from '@/components/custom/ErrorBoundary';
import { FullScreenErrorFallback } from '@/components/custom/ErrorFallback';
import FactPage from '@/components/custom/facts/FactPage';
import MeraAiRouteGate from '@/components/custom/for-you/locked/MeraAiRouteGate';
import { useReportSurface } from '@/components/custom/nav/current-surface';
import { PageRedirect } from '@/components/custom/nav/LegacyRedirect';
import { isHeadlineSectionId } from '@/lib/stores/fact-rows-selector';
import { useLocalSearchParams } from 'expo-router';

export default function InterestRoute() {
  const { factId, statement, via } = useLocalSearchParams<{
    factId?: string;
    statement?: string;
    via?: string;
  }>();
  useReportSurface(`interest:${factId ?? ''}`);
  // A country section is not a fact: its old links land on the Feed.
  if (factId && isHeadlineSectionId(factId)) return <PageRedirect page="feed" />;
  return (
    <MeraAiRouteGate>
      <ErrorBoundary level="screen" FallbackComponent={FullScreenErrorFallback}>
        <FactPage factId={factId ?? ''} statement={statement ?? ''} arrivedFromNext={via === 'next'} />
      </ErrorBoundary>
    </MeraAiRouteGate>
  );
}
