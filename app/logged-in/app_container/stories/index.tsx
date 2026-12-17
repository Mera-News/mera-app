import ErrorBoundary from '@/components/custom/ErrorBoundary';
import { FullScreenErrorFallback } from '@/components/custom/ErrorFallback';
import { useRegisterTabStack } from '@/components/custom/nav/navigate-to-page';
import { StoriesPages } from '@/components/custom/tracked-stories/StoriesPages';

export default function StoriesTab() {
  useRegisterTabStack('stories');
  return (
    <ErrorBoundary level="screen" FallbackComponent={FullScreenErrorFallback}>
      <StoriesPages />
    </ErrorBoundary>
  );
}
