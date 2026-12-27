// Setup's Mera AI page. A reader who has Mera AI already sees it with the plan's name (or the trial's end)
// and one button on to the facts. Otherwise it is the optional offer, shown only to a reader the locked For
// You screen would offer the trial. Try starts it on our server (no store purchase, no card) and setup goes on; on a failure the reader stays
// and reads why. "Continue without Mera AI" only notes, on this device, that setup ends on Explore; For You
// still offers the trial.
// Nothing here tracks who sees or taps it.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { TrialButton, useTrialStart } from '@/components/custom/for-you/locked/trial-offer';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { useMeraAi } from '@/lib/subscription/use-mera-ai';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import { SHEET_MAX_SCALE } from '../parts/BlankSentence';
import { ROUND_SIZE } from '../parts/TopBar';
import { CUE, Cue, TrialField, TrialGroup, useTrialClock } from '../parts/TrialPicture';

export interface TrialStepProps {
    offered: boolean;
    /** There is no trial for this reader: the page is left at once. */
    gone: boolean;
    /** Articles published in the last 24 hours, or null while not known. */
    articleCount: number | null;
    onBack: () => void;
    onDone: () => void;
    tapped: () => boolean;
    /** The trial was started here. */
    onStarted: () => void;
}

/** The paid plan's name or the running trial's end; null when neither is known. */
function usePlanLine(): string | null {
    const { t, i18n } = useTranslation();
    const store = useSubscriptionStore((s) => s.tier);
    const server = useSubscriptionStore((s) => (s.serverPaid ? s.serverTier : null));
    const trialEndsAt = useSubscriptionStore((s) => s.trialEndsAt);
    if (store === 'professional' || server === 'professional') return t('configPanel.professionalPlan');
    if (store === 'individual' || server === 'individual') return t('configPanel.individualPlan');
    const ends = trialEndsAt ? Date.parse(trialEndsAt) : NaN;
    if (!(ends > Date.now())) return null;
    return t('settings.trialEndsOn', { date: new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'long' }).format(ends) });
}

export default function TrialStep({ offered, gone, articleCount, onBack, onDone, tapped, onStarted }: TrialStepProps) {
    const { t, i18n } = useTranslation();
    const c = useColors();
    const dir = useOnboardingDirection();
    const insets = useSafeAreaInsets();
    const { width, height } = useWindowDimensions();
    const clock = useTrialClock();
    const { busy, noticeText, start } = useTrialStart();
    const pressed = useRef(false);
    // A start that ran out of time may still succeed: then the page goes on, unless the reader tapped again.
    const late = useRef(false);
    const meraAi = useMeraAi();
    // Set by a tap on Try: the page stays the offer while the start turns Mera AI on.
    const [tried, setTried] = useState(false);
    const planLine = usePlanLine();
    const mine = meraAi === 'on' && !tried;
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    // Only before a tap: a refused start turns the offer off, and its message must be read.
    useEffect(() => {
        if (gone && !pressed.current) onDone();
    }, [gone, onDone]);
    useEffect(() => {
        if (!late.current || meraAi !== 'on') return;
        onStarted();
        onDone();
    }, [meraAi, onDone, onStarted]);

    const onTry = async () => {
        if (busy) return;
        pressed.current = true;
        setTried(true);
        late.current = false;
        const result = await start();
        // Noted even if the reader has gone on: the page is not for them again.
        if (result === 'started') onStarted();
        if (!mounted.current) return;
        late.current = result === 'offline';
        // Refused: the page follows the plan again.
        if (result === 'used' || result === 'failed') setTried(false);
        if (result === 'started') onDone();
    };

    const onWithout = () => {
        if (!tapped()) return;
        late.current = false;
        onDone();
    };

    // More than a screen of text (large text): the picture shrinks first; the buttons never scroll.
    const [tight, setTight] = useState(false);
    const viewport = useRef(0);
    const small = height < 800 || tight;
    const blockHeight = tight ? 0 : small ? 344 : 432;
    const fieldHeight = tight ? 300 : small ? 366 : 432;
    const count = articleCount ? new Intl.NumberFormat(i18n.language).format(articleCount) : null;
    const text = (size: number, color: string, weight: '500' | '600' | '700') =>
        ({ lineHeight: Math.ceil(size * 1.4), fontSize: size, color, fontWeight: weight, textAlign: 'center' }) as const;
    const scale = { maxFontSizeMultiplier: SHEET_MAX_SCALE };
    // Neither offered nor settled: the offer or the plan is still being read, and Try's place is held.
    const unknown = !offered && !gone && !mine;
    const tryShown = unknown || busy || offered;

    const row = (group: 'news' | 'ai') => (
        <View style={[styles.row, { flexDirection: dir.row }]}>
            <View style={[styles.art, small && styles.artSmall]}>
                <TrialGroup clock={clock} group={group} width={width} />
            </View>
            <Cue clock={clock} from={group === 'news' ? CUE.newsText : CUE.aiText} style={styles.rowText}>
              <View accessible style={styles.pair} testID={`setup-trial-row-${group}`}>
                <View testID={`setup-trial-pill-${group}`} style={[styles.pill, { alignSelf: dir.flip ? 'flex-end' : 'flex-start' }, group === 'news' ? { borderColor: c.ink } : { borderColor: c.accent, backgroundColor: c.accent }]}>
                    <Text {...scale} style={text(14, group === 'news' ? c.ink : c.onAccent, '600')}>
                        {t(group === 'news' ? 'onboarding.v2.trial.withNews' : 'onboarding.v2.trial.withAi')}
                    </Text>
                </View>
                <Text {...scale} style={[text(small ? 15 : 16, c.ink, '500'), { textAlign: 'left' }, dir.text]}>
                    {t(group === 'news' ? 'onboarding.v2.trial.withNewsLine' : 'onboarding.v2.trial.withAiLine')}
                </Text>
              </View>
            </Cue>
        </View>
    );

    return (
        <View style={styles.fill}>
            {/* The field and the bar stand still: scrolled text never reaches the status bar. */}
            <TrialField clock={clock} width={width} height={fieldHeight} />
            <View style={[styles.bar, { flexDirection: dir.row, marginTop: insets.top }]}>
                <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={t('onboarding.v2.top.back')} style={styles.back} testID="onboarding-back">
                    <MaterialIcons {...DECORATIVE_ICON_A11Y} name="chevron-left" size={28} color={c.ink2} style={{ transform: [{ scaleX: dir.mirror }] }} />
                </Pressable>
                {mine && !planLine ? null : (
                    <View style={[styles.optional, { borderColor: c.line, backgroundColor: c.base }]} testID="setup-trial-plan">
                        <Text {...scale} style={text(14, c.ink, '600')}>
                            {mine ? planLine : t('onboarding.v2.trial.optional')}
                        </Text>
                    </View>
                )}
            </View>
        <ScrollView
            style={styles.fill}
            contentContainerStyle={styles.content}
            onLayout={(e) => {
                viewport.current = e.nativeEvent.layout.height;
            }}
            onContentSizeChange={(_w, content) => {
                // Not while a failed Try's line is up: nothing moves under the reader's eyes, nor stays small after.
                if (!noticeText && viewport.current && content > viewport.current + 1) setTight(true);
            }}
            testID="onboarding-trial"
        >
            <View style={{ minHeight: Math.max(0, blockHeight - insets.top - ROUND_SIZE) }}>
                <Text {...scale} accessibilityRole="header" style={[text(28, c.ink, '700'), styles.side]}>
                    {t(mine ? 'onboarding.v2.trial.planTitle' : 'onboarding.v2.trial.title')}
                </Text>
                <View style={[styles.hero, styles.side, tight && styles.heroTight]}>
                    <Cue clock={clock} from={CUE.number}>
                      <View accessible testID="setup-trial-figure">
                        {count ? (
                            <Text {...scale} numberOfLines={1} adjustsFontSizeToFit style={[text(small ? 46 : 58, c.ink, '700'), styles.number]} testID="setup-trial-count">
                                {count}
                            </Text>
                        ) : null}
                        <Text {...scale} style={text(count ? 17 : 22, c.ink, '600')} testID="setup-trial-published">
                            {count ? t('onboarding.v2.trial.published', { count: articleCount ?? 0 }) : t('onboarding.v2.trial.publishedNoCount')}
                        </Text>
                      </View>
                    </Cue>
                    <Cue clock={clock} from={CUE.never}>
                        <Text {...scale} style={text(16, c.ink2, '500')}>
                            {t('onboarding.v2.trial.never')}
                        </Text>
                    </Cue>
                </View>
            </View>
            <View style={styles.rows}>
                {row('news')}
                {row('ai')}
            </View>
        </ScrollView>
            <View style={[styles.buttons, { paddingBottom: insets.bottom + 12 }]}>
                {noticeText ? (
                    <Text {...scale} accessibilityLiveRegion="polite" style={text(14, c.ink, '500')} testID="setup-trial-notice">
                        {noticeText}
                    </Text>
                ) : null}
                {mine ? (
                    <TrialButton testID="setup-trial-profile" label={t('onboarding.v2.trial.planButton')} onPress={() => tapped() && onDone()} />
                ) : (
                    <>
                        {tryShown ? (
                            <View
                                pointerEvents={unknown ? 'none' : 'auto'}
                                accessibilityElementsHidden={unknown}
                                importantForAccessibility={unknown ? 'no-hide-descendants' : 'auto'}
                                style={[styles.tryBlock, { opacity: unknown ? 0 : 1 }]}
                            >
                                <TrialButton testID="setup-trial-try" label={t('meraAiLock.tryFree')} busy={busy} onPress={() => void onTry()} />
                                <Text {...scale} style={text(14, c.ink3, '500')}>
                                    {t('onboarding.v2.trial.noCard')}
                                </Text>
                            </View>
                        ) : null}
                        <TrialButton testID="setup-trial-continue" label={t('onboarding.v2.trial.without')} secondary busy={busy} onPress={onWithout} />
                    </>
                )}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    content: { flexGrow: 1 },
    side: { paddingHorizontal: 20 },
    bar: { alignItems: 'center', justifyContent: 'space-between', minHeight: ROUND_SIZE, paddingHorizontal: 8 },
    back: { width: ROUND_SIZE, height: ROUND_SIZE, alignItems: 'center', justifyContent: 'center' },
    // A long language wraps; the radius rounds one line fully and still suits two.
    optional: { flexShrink: 1, borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 2, marginHorizontal: 12 },
    hero: { flex: 1, justifyContent: 'center', gap: 6, paddingBottom: 40 },
    heroTight: { paddingTop: 20, paddingBottom: 12 },
    number: { letterSpacing: -1, fontVariant: ['tabular-nums'] },
    rows: { flexGrow: 1, justifyContent: 'center', gap: 8, paddingVertical: 8 },
    row: { alignItems: 'center', paddingHorizontal: 4, gap: 4 },
    art: { width: 148, alignItems: 'center' },
    artSmall: { width: 134 },
    rowText: { flex: 1 },
    pair: { gap: 4 },
    pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 2 },
    buttons: { paddingHorizontal: 20, paddingTop: 8, gap: 12 },
    tryBlock: { gap: 6 },
});
