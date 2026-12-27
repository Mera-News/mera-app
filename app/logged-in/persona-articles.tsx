import ErrorBoundary from '@/components/custom/ErrorBoundary';
import { FullScreenErrorFallback } from '@/components/custom/ErrorFallback';
import PersonaArticleList from '@/components/custom/config-panel/PersonaArticleList';
import { GluestackUIProvider } from '@/components/ui/gluestack-ui-provider';
import { router, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export default function PersonaArticles() {
    const params = useLocalSearchParams<{ topicTexts: string; factId?: string; topicId?: string; factStatement?: string }>();
    const topicTexts = params.topicTexts ? (JSON.parse(params.topicTexts) as string[]) : [];
    const factStatement = params.factStatement;

    if (topicTexts.length === 0) {
        router.back();
        return null;
    }

    return (
        <GluestackUIProvider>
            <View style={{ flex: 1 }}>
                <SafeAreaView style={{ flex: 1 }}>
                    <ErrorBoundary level="screen" FallbackComponent={FullScreenErrorFallback}>
                        <PersonaArticleList
                            topicTexts={topicTexts}
                            factId={params.factId}
                            topicId={params.topicId}
                            factStatement={factStatement}
                            onBack={() => router.back()}
                        />
                    </ErrorBoundary>
                </SafeAreaView>
            </View>
        </GluestackUIProvider>
    );
}
