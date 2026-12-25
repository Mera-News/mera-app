// Setup's news page of one fact: the fact page's cards as a preview, or what is in their place. Its numbers
// come from the fact's card (useFactCards), so page and card never disagree; the client's news groups leave
// a country home out on purpose and are not read here.
import React, { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { FactCardState } from '@/components/custom/facts/use-fact-cards';
import FactFeedScreen from '@/components/custom/for-you/FactFeedScreen';
import { useProcessingSnapshot } from '@/components/custom/processing/use-processing-snapshot';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

import { useContinue } from '../flow/continue';
import { useNewsProblem } from './news-problem';
import NewsRun from './NewsRun';

export default function FactNews({ fact, state, onContinue }: { fact: Fact; state: FactCardState; onContinue: () => void }) {
    const { t } = useTranslation();
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const problemKey = useNewsProblem();
    const processing = useProcessingSnapshot();
    const [readLater] = useState(() => () => toastManager.showInfo(t('onboarding.v2.news.readLater')));
    useContinue({ enabled: true, onPress: onContinue });

    const { progress, stories } = state;
    const nothing =
        !problemKey &&
        (progress === 'empty' || progress === 'failed' || (progress === null && !!state.props.stats && stories === 0 && !processing.visible));
    const line = (
        <Text style={[styles.watching, { color: colors.ink2 }]} testID="onboarding-news-watching">
            {t('onboarding.v2.news.watchingNews')}
        </Text>
    );

    return (
        <NewsRun
            problem={problemKey ? t(problemKey) : null}
            nothing={nothing ? line : null}
            nothingSpoken={t('onboarding.v2.news.watchingNews')}
        >
            {stories > 0 ? (
                <FactFeedScreen
                    factId={fact.id}
                    statement={fact.statement}
                    onPreviewPress={readLater}
                    previewEmpty={line}
                    previewFooter={
                        <Text style={[styles.more, { color: colors.ink3 }]} testID="onboarding-news-more">
                            {t('onboarding.v2.news.moreAfter')}
                        </Text>
                    }
                    bottomClearance={insets.bottom + 110}
                />
            ) : null}
        </NewsRun>
    );
}

const styles = StyleSheet.create({
    watching: { fontSize: 17, lineHeight: 24, textAlign: 'center', paddingHorizontal: 24, paddingTop: 32 },
    more: { fontSize: 14, lineHeight: 20, textAlign: 'center', paddingTop: 20 },
});
