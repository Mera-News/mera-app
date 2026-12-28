// Setup's question card: the dots, one question and Continue. The host draws it over the screen, and a sheet
// in its own window.
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { TAB_ORDER, type TabId } from '@/components/custom/nav/page-registry';
import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { dotCount, dotNumber } from '@/components/custom/onboarding/flow/onboarding-step';
import { useKeyboardHeight } from '@/components/custom/onboarding/flow/use-keyboard-up';
import { SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';
import { Appear } from '@/components/ui/appear';
import { TAB_BAR_HEIGHT, useTabBarTop } from '@/lib/navigation/tab-bar';
import { continueSetup, reportSetupCardHeight, useSetupAsked, useSetupStep, type SetupStep } from '@/lib/setup/setup-store';
import { trialOnOffer, useServerTrialOffer } from '@/lib/subscription/trial';
import { useMeraAi } from '@/lib/subscription/use-mera-ai';
import { useColors, useThemeMode } from '@/lib/theme/tokens';

import { useSetupAdded } from './use-setup-added';

const WORDS = {
    live: { ask: 'onboarding.v2.country.newsSentence', skip: 'onboarding.v2.card.skipPlaces', added: 'onboarding.v2.card.placesAdded' },
    trust: { ask: 'onboarding.v2.sources.sentence', skip: 'onboarding.v2.card.skipPublications', added: 'onboarding.v2.card.publicationsAdded' },
    follow: { ask: 'onboarding.v2.card.stories', skip: 'onboarding.v2.card.skipStories', added: 'onboarding.v2.card.storiesFollowed' },
    trial: { ask: 'onboarding.v2.trial.title', skip: null, added: null },
    facts: { ask: 'onboarding.v2.card.profile', skip: 'onboarding.v2.card.skipProfile', added: 'onboarding.v2.card.factsAdded' },
    feed: { ask: 'onboarding.v2.card.feed', skip: null, added: null },
    notifications: { ask: 'onboarding.v2.notify.sentence', skip: 'onboarding.v2.card.skipReminder', added: 'onboarding.v2.card.timesAdded' },
    ending: { ask: 'onboarding.v2.ending.title', skip: null, added: null },
} as const;

/** The tab the card's arrow points at once something is added; on the Feed question at once. */
const TAB_OF: Partial<Record<SetupStep, TabId>> = { live: 'world', trust: 'world', follow: 'stories', facts: 'feed', feed: 'feed', notifications: 'you' };

const GAP = 12;
const SIDE = 14;
const ARROW = 14;
/** Anything past Latin, Greek and Cyrillic: a script that needs the taller lines. */
const TALL = /[^\u0000-\u052F\u2000-\u206F]/;
/** iOS's bar floats this far in from the sides; Android's spans the window. */
const BAR_INSET = Platform.OS === 'ios' ? 20 : 0;

/** Reads the store and the counts itself. At one place from the window's bottom, so it goes in a view that
 *  fills the window: over a screen, or with `inSheet` in a sheet's window. */
export default function SetupCard({ inSheet = false }: { inSheet?: boolean }): React.ReactElement | null {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const insets = useSafeAreaInsets();
    const { width, height } = useWindowDimensions();
    // The design's border and coming dots on dark, where the hairline token is too faint.
    const edge = useThemeMode() === 'light' ? colors.line : '#555555';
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
    const words = step ? WORDS[step] : null;
    const line =
        !words || added === null
            ? ''
            : added > 0 && words.added
              ? t(words.added, { count: added })
              : asked && words.skip
                ? t(words.skip)
                : t(words.ask).replace('{blank}', '').trim();
    const shown = step !== null && added !== null && keyboard === 0;
    const tight = !TALL.test(line);
    const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
    useEffect(() => scroller.current?.scrollTo({ y: 0, animated: false }), [line]);

    useEffect(() => {
        if (!inSheet && !shown) reportSetupCardHeight(0);
    }, [inSheet, shown]);
    useEffect(() => (inSheet ? undefined : () => reportSetupCardHeight(0)), [inSheet]);

    // A new question takes the screen reader to the card; new words on it are read out (Android's
    // live region does that itself).
    const said = useRef<React.ComponentRef<typeof Text>>(null);
    const spoken = useRef<SetupStep | null>(null);
    useEffect(() => {
        if (!shown || !line) return;
        if (spoken.current !== step) {
            spoken.current = step;
            if (said.current) AccessibilityInfo.sendAccessibilityEvent(said.current, 'focus');
        } else if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(line);
    }, [shown, step, line]);

    if (step === null || added === null) return null;

    const pages = dotCount(step, ai, trialOnOffer(offer));
    const page = dotNumber(step, pages);
    // A tab first reports the bare home-indicator inset: that is not the bar yet.
    const barTop = measuredTop !== null && measuredTop > insets.bottom ? measuredTop : insets.bottom + TAB_BAR_HEIGHT;
    const tab = TAB_OF[step];
    // `left` mirrors with the layout, as the native bar does.
    const arrowLeft = tab ? BAR_INSET + ((width - 2 * BAR_INSET) * (TAB_ORDER.indexOf(tab) + 0.5)) / TAB_ORDER.length - SIDE - ARROW / 2 : 0;

    return (
        <Appear
            show={keyboard === 0}
            style={[styles.card, { backgroundColor: colors.surfaceRaised, borderColor: edge, bottom: barTop + GAP }]}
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
                                { backgroundColor: i + 1 === page ? colors.ink : i + 1 < page ? colors.ink3 : edge },
                            ]}
                        />
                    ))}
                </View>
            ) : null}
            {/* At large text the card grows upwards, then its words scroll. */}
            <ScrollView
                ref={scroller}
                style={[styles.scroll, { maxHeight: height * 0.3 }]}
                contentContainerStyle={[styles.words, step === 'notifications' && styles.shorter]}
                accessibilityLiveRegion="polite"
            >
                <Text ref={said} maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[asked && !added ? styles.asked : [styles.line, tight && styles.lineTight], { color: colors.ink }, dir.text]} testID="setup-card-line">
                    {line}
                </Text>
                {step === 'facts' && !asked && !added ? (
                    <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.more, tight && styles.moreTight, { color: colors.ink2 }, dir.text]}>{t('onboarding.v2.card.profileMore')}</Text>
                ) : null}
            </ScrollView>
            <Pressable onPress={continueSetup} accessibilityRole="button" style={[styles.button, { backgroundColor: colors.accent }]} testID="setup-continue">
                <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.label, { color: colors.onAccent }]}>
                    {t(step === 'ending' ? 'onboarding.v2.ending.start' : 'onboarding.v2.top.continue')}
                </Text>
            </Pressable>
            {(added > 0 || step === 'feed') && !inSheet && tab ? (
                <View style={[styles.arrow, { left: arrowLeft, backgroundColor: colors.surfaceRaised, borderColor: edge }]} testID="setup-card-arrow" />
            ) : null}
        </Appear>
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
    scroll: { flexGrow: 0, marginVertical: 12 },
    words: { minHeight: 84, justifyContent: 'center', gap: 4 },
    shorter: { minHeight: 72 },
    // A square turned on its corner: the two lower edges show under the card.
    arrow: {
        position: 'absolute',
        bottom: -ARROW / 2 - 1,
        width: ARROW,
        height: ARROW,
        borderRightWidth: 1,
        borderBottomWidth: 1,
        transform: [{ rotate: '45deg' }],
    },
    // Line heights of 1.4 and over: no script is clipped. The Tight ones are the design's, for TALL's others.
    // Bold: the drawing's browser draws its semibold this heavy.
    line: { fontSize: 23, lineHeight: 33, fontWeight: '700' },
    lineTight: { lineHeight: 30 },
    asked: { fontSize: 20, lineHeight: 28, fontWeight: '700' },
    more: { fontSize: 17, lineHeight: 24 },
    moreTight: { lineHeight: 22 },
    button: { minHeight: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
    label: { fontSize: 17, lineHeight: 24, fontWeight: '600', textAlign: 'center' },
});
