import { navigateToPage } from '@/components/custom/nav/navigate-to-page';
import ErrorBoundary from '@/components/custom/ErrorBoundary';
import { FullScreenErrorFallback } from '@/components/custom/ErrorFallback';
import StoryTimelineScreen from '@/components/custom/tracked-stories/StoryTimelineScreen';
import { GluestackUIProvider } from '@/components/ui/gluestack-ui-provider';
import { Redirect, router, useCanGoBack, useLocalSearchParams } from 'expo-router';
import React from 'react';

export default function StoryTimeline() {
    const params = useLocalSearchParams<{ trackedStoryId?: string }>();
    const trackedStoryId = params.trackedStoryId;

    // The hook, not router.canGoBack(): during the first render that one still answers for the screen underneath.
    const [canGoBack] = React.useState(useCanGoBack());

    // A missing param means a malformed deep link, often with no history to go
    // back to. Navigating during render is a side effect in render; a
    // Redirect is the declarative equivalent and always has a destination.
    if (!trackedStoryId || typeof trackedStoryId !== 'string') {
        return <Redirect href="/logged-in/app_container/stories" />;
    }

    const handleBack = () => {
        if (canGoBack) {
            router.back();
        } else {
            router.replace('/logged-in/app_container/stories');
        }
    };

    return (
        <GluestackUIProvider>
            <ErrorBoundary level="screen" FallbackComponent={FullScreenErrorFallback}>
                <StoryTimelineScreen
                    key={trackedStoryId}
                    trackedStoryId={trackedStoryId}
                    onBack={handleBack}
                    onDeleted={() => navigateToPage('stories', { replace: !canGoBack })}
                />
            </ErrorBoundary>
        </GluestackUIProvider>
    );
}
