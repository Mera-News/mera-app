// Setup's question card: the dots, one question and Continue. The host draws it over the screen, and a sheet
// in its own window.
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { dotCount, dotNumber } from '@/components/custom/onboarding/flow/onboarding-step';
import { useKeyboardHeight } from '@/components/custom/onboarding/flow/use-keyboard-up';
import { TAB_BAR_HEIGHT, useTabBarTop } from '@/lib/navigation/tab-bar';
import { continueSetup, reportSetupCardHeight, useSetupAsked, useSetupStep } from '@/lib/setup/setup-store';
import { trialOnOffer, useServerTrialOffer } from '@/lib/subscription/trial';
import { useMeraAi } from '@/lib/subscription/use-mera-ai';
import { useColors } from '@/lib/theme/tokens';

import { useSetupAdded } from './use-setup-added';

const WORDS = {
    live: { ask: 'onboarding.v2.country.newsSentence', skip: 'onboarding.v2.card.skipPlaces', added: 'onboarding.v2.card.placesAdded' },
    trust: { ask: 'onboarding.v2.sources.sentence', skip: 'onboarding.v2.card.skipPublications', added: 'onboarding.v2.card.publicationsAdded' },
    follow: { ask: 'onboarding.v2.card.stories', skip: 'onboarding.v2.card.skipStories', added: 'onboarding.v2.card.storiesFollowed' },
    trial: { ask: 'onboarding.v2.trial.title', skip: null, added: null },
    facts: { ask: 'onboarding.v2.card.profile', skip: 'onboarding.v2.card.skipProfile', added: 'onboarding.v2.card.factsAdded' },
    notifications: { ask: 'onboarding.v2.notify.sentence', skip: 'onboarding.v2.card.skipReminder', added: null },
    ending: { ask: 'onboarding.v2.ending.title', skip: null, added: null },
} as const;

const GAP = 12;
const SIDE = 14;

/** Reads the store and the counts itself. At one place from the window's bottom, so it goes in a view that
 *  fills the window: over a screen, or with `inSheet` in a sheet's window. */
export default function SetupCard({ inSheet = false }: { inSheet?: boolean }): React.ReactElement | null {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const insets = useSafeAreaInsets();
    const step = useSetupStep();
    const live = useSetupAdded(step);
    // A sheet keeps the count it opened with, or the words change as it closes.
    const [atOpen, setAtOpen] = useState<number | null>(null);
    if (inSheet && atOpen === null && live !== null) setAtOpen(live);
    const added = inSheet ? atOpen : live;
    const asked = useSetupAsked();
    const ai = useMeraAi();
    const offer = useServerTrialOffer();
    const measuredTop = useTabBarTop();
    const keyboard = useKeyboardHeight();
    // Gone while the keyboard is up, and until the count is read: never a false zero.
    const shown = step !== null && added !== null && keyboard === 0;

    useEffect(() => {
        if (!inSheet && !shown) reportSetupCardHeight(0);
    }, [inSheet, shown]);
    useEffect(() => (inSheet ? undefined : () => reportSetupCardHeight(0)), [inSheet]);

    if (step === null || added === null || keyboard > 0) return null;

    const words = WORDS[step];
    const line =
        added > 0 && words.added
            ? t(words.added, { count: added })
            : asked && words.skip
              ? t(words.skip)
              : t(words.ask).replace('{blank}', '').trim();
    const pages = dotCount(step, ai, trialOnOffer(offer));
    const page = dotNumber(step, pages);
    // A tab first reports the bare home-indicator inset: that is not the bar yet.
    const barTop = measuredTop !== null && measuredTop > insets.bottom ? measuredTop : insets.bottom + TAB_BAR_HEIGHT;

    return (
        <View
            style={[styles.card, { backgroundColor: colors.surfaceRaised, borderColor: colors.line, bottom: barTop + GAP }]}
            onLayout={inSheet ? undefined : (e) => reportSetupCardHeight(e.nativeEvent.layout.height)}
            testID="setup-card"
        >
            {page ? (
                <View
                    style={[styles.dots, { flexDirection: dir.row }]}
                    accessible
                    accessibilityLabel={t('onboarding.v2.top.step', { current: page, total: pages })}
                >
                    {Array.from({ length: pages }, (_, i) => (
                        <View
                            key={i}
                            style={[
                                styles.dot,
                                i + 1 === page && styles.current,
                                { backgroundColor: i + 1 === page ? colors.ink : i + 1 < page ? colors.ink3 : colors.line },
                            ]}
                        />
                    ))}
                </View>
            ) : null}
            <View style={styles.words} accessibilityLiveRegion="polite">
                <Text style={[asked && !added ? styles.asked : styles.line, { color: colors.ink }, dir.text]} testID="setup-card-line">
                    {line}
                </Text>
                {step === 'facts' && !asked && !added ? (
                    <Text style={[styles.more, { color: colors.ink2 }, dir.text]}>{t('onboarding.v2.card.profileMore')}</Text>
                ) : null}
            </View>
            <Pressable onPress={continueSetup} accessibilityRole="button" style={[styles.button, { backgroundColor: colors.accent }]} testID="setup-continue">
                <Text style={[styles.label, { color: colors.onAccent }]}>
                    {t(step === 'ending' ? 'onboarding.v2.ending.start' : 'onboarding.v2.top.continue')}
                </Text>
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        position: 'absolute',
        left: SIDE,
        right: SIDE,
        borderWidth: 1,
        borderRadius: 22,
        paddingHorizontal: 20,
        paddingTop: 16,
        paddingBottom: 16,
    },
    dots: { gap: 6 },
    dot: { width: 6, height: 6, borderRadius: 3 },
    current: { width: 18 },
    words: { minHeight: 84, justifyContent: 'center', gap: 4, marginVertical: 12 },
    // Line heights of 1.4 and over: no script is clipped.
    line: { fontSize: 23, lineHeight: 33, fontWeight: '600' },
    asked: { fontSize: 20, lineHeight: 28, fontWeight: '600' },
    more: { fontSize: 17, lineHeight: 24 },
    button: { minHeight: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
    label: { fontSize: 17, lineHeight: 24, fontWeight: '600', textAlign: 'center' },
});
