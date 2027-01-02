// Setup's Mera AI page: what Mera AI adds, its switch and Continue. Continue with the switch off saves
// that as the reader's choice, so free days never turn Mera AI on by themselves.
// Nothing here tracks who sees or taps it.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import MeraAiSwitch from '@/components/custom/for-you/locked/MeraAiSwitch';
import { TrialButton } from '@/components/custom/for-you/locked/trial-offer';
import { Cue, useCueClock } from '@/components/custom/setup-light/cue';
import SetupGroup from '@/components/custom/setup-light/SetupGroup';
import SetupLight from '@/components/custom/setup-light/SetupLight';
import { setMeraAiOff, useMeraAi } from '@/lib/subscription/use-mera-ai';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import { SHEET_MAX_SCALE } from '../parts/BlankSentence';

const ROUND_SIZE = 44;
/** When each part arrives (ms). The light is there from the start. */
const CUE = { number: 550, never: 950, news: 1500, newsText: 2050, ai: 2750, aiText: 3350 } as const;

export interface TrialStepProps {
    /** Articles published in the last 24 hours, or null while not known. */
    articleCount: number | null;
    onBack: () => void;
    onDone: () => void;
    /** Closes setup. Given only on a run that can be left. */
    onLeave?: () => void;
    tapped: () => boolean;
    /** The trial was started here. */
    onStarted: () => void;
}

export default function TrialStep({ articleCount, onBack, onDone, onLeave, tapped, onStarted }: TrialStepProps) {
    const { t, i18n } = useTranslation();
    const c = useColors();
    const dir = useOnboardingDirection();
    const insets = useSafeAreaInsets();
    const { height } = useWindowDimensions();
    const clock = useCueClock();
    const meraAi = useMeraAi();
    const [busy, setBusy] = useState(false);
    // After a tap on the switch the page keeps its size, whatever line appears below.
    const switched = useRef(false);
    const onBusy = (next: boolean) => {
        switched.current = true;
        setBusy(next);
    };

    const onContinue = () => {
        if (!tapped()) return;
        if (meraAi === 'off') void setMeraAiOff(true);
        onDone();
    };

    // More than a screen of text (large text): the light shrinks first, then the middle scrolls; the switch and Continue never do.
    const [tight, setTight] = useState(false);
    const viewport = useRef(0);
    const small = height < 800 || tight;
    const count = articleCount ? new Intl.NumberFormat(i18n.language).format(articleCount) : null;
    const text = (size: number, color: string, weight: '500' | '600' | '700') =>
        ({ lineHeight: Math.ceil(size * 1.4), fontSize: size, color, fontWeight: weight, textAlign: 'center' }) as const;
    const scale = { maxFontSizeMultiplier: SHEET_MAX_SCALE };
    const body = (color: string) => [text(small ? 15 : 16, color, '500'), { textAlign: 'left' as const }, dir.text];
    const row = (group: 'news' | 'ai') => (
        <View style={[styles.row, { flexDirection: dir.row }]}>
            <Cue clock={clock} from={CUE[group]} style={[styles.art, small && styles.artSmall]}>
                <SetupGroup group={group} />
            </Cue>
            <Cue clock={clock} from={group === 'news' ? CUE.newsText : CUE.aiText} style={[styles.rowText, dir.flip ? styles.endLeft : styles.endRight]}>
              <View accessible style={styles.pair} testID={`setup-trial-row-${group}`}>
                <View testID={`setup-trial-pill-${group}`} style={[styles.pill, { alignSelf: dir.flip ? 'flex-end' : 'flex-start' }, group === 'news' ? { borderColor: c.ink } : { borderColor: c.accent, backgroundColor: c.accent }]}>
                    <Text {...scale} style={text(14, group === 'news' ? c.ink : c.onAccent, '600')}>
                        {t(group === 'news' ? 'onboarding.v2.trial.withNews' : 'onboarding.v2.trial.withAi')}
                    </Text>
                </View>
                <Text {...scale} style={body(c.ink)}>
                    {t(group === 'news' ? 'onboarding.v2.trial.withNewsLine' : 'onboarding.v2.trial.withAiLine')}
                </Text>
              </View>
            </Cue>
        </View>
    );

    return (
        <View style={styles.fill}>
            {/* It starts under the status bar, so scrolled text never reaches it. */}
            <ScrollView
                style={[styles.fill, { marginTop: insets.top + 36 }]}
                contentContainerStyle={styles.content}
                onLayout={(e) => {
                    viewport.current = e.nativeEvent.layout.height;
                }}
                onContentSizeChange={(_w, content) => {
                    if (!switched.current && viewport.current && content > viewport.current + 1) setTight(true);
                }}
                testID="onboarding-trial"
            >
                <Text {...scale} accessibilityRole="header" style={[text(small ? 24 : 26, c.ink, '700'), styles.side]}>
                    {t('onboarding.v2.trial.title')}
                </Text>
                <Text {...scale} style={[text(small ? 15 : 17, c.ink, '500'), styles.side]}>
                    {t('onboarding.v2.trial.titleMore')}
                </Text>
                <View style={{ marginTop: small ? 8 : 21 }}>
                    <SetupLight compact={small} />
                </View>
                {/* The negative margins take up the room the tall line boxes add. */}
                <Cue clock={clock} from={CUE.number} style={styles.figure}>
                    <View accessible testID="setup-trial-figure">
                        {count ? (
                            <Text {...scale} numberOfLines={1} adjustsFontSizeToFit style={[text(small ? 38 : 46, c.ink, '700'), styles.number]} testID="setup-trial-count">
                                {count}
                            </Text>
                        ) : null}
                        <Text {...scale} style={[text(count ? (small ? 15 : 16) : 22, c.ink, '600'), count ? styles.published : styles.alone]} testID="setup-trial-published">
                            {count ? t('onboarding.v2.trial.published', { count: articleCount ?? 0 }) : t('onboarding.v2.trial.publishedNoCount')}
                        </Text>
                    </View>
                </Cue>
                <Cue clock={clock} from={CUE.never} style={styles.side}>
                    <Text {...scale} style={text(14.5, c.ink2, '500')}>
                        {t('onboarding.v2.trial.never')}
                    </Text>
                </Cue>
                <View style={[styles.rows, small && styles.rowsSmall]}>
                    {row('news')}
                    {row('ai')}
                </View>
            </ScrollView>
            <View style={[styles.bar, { flexDirection: dir.row, top: insets.top }]}>
                <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={t('onboarding.v2.top.back')} style={styles.back} testID="onboarding-back">
                    <MaterialIcons {...DECORATIVE_ICON_A11Y} name="chevron-left" size={28} color={c.ink2} style={{ transform: [{ scaleX: dir.mirror }] }} />
                </Pressable>
                {onLeave ? (
                    <Pressable onPress={onLeave} accessibilityRole="button" accessibilityLabel={t('onboarding.v2.top.leave')} style={styles.back} testID="setup-leave">
                        <MaterialIcons {...DECORATIVE_ICON_A11Y} name="close" size={24} color={c.ink2} />
                    </Pressable>
                ) : null}
            </View>
            <View style={[styles.buttons, { paddingBottom: insets.bottom + 12 }]}>
                <MeraAiSwitch testID="setup-trial-switch" onBusy={onBusy} onStarted={onStarted} />
                <TrialButton testID="setup-trial-continue" label={t('onboarding.v2.top.continue')} busy={busy} onPress={onContinue} />
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    content: { flexGrow: 1 },
    side: { paddingHorizontal: 20 },
    bar: { position: 'absolute', left: 0, right: 0, alignItems: 'center', justifyContent: 'space-between', minHeight: ROUND_SIZE, paddingHorizontal: 8 },
    back: { width: ROUND_SIZE, height: ROUND_SIZE, alignItems: 'center', justifyContent: 'center' },
    figure: { marginTop: -10, paddingHorizontal: 20 },
    number: { letterSpacing: -1, fontVariant: ['tabular-nums'] },
    published: { marginTop: -9 },
    alone: { marginTop: 20 },
    rows: { flexGrow: 1, justifyContent: 'center', gap: 26, paddingTop: 30, paddingBottom: 24 },
    rowsSmall: { gap: 16, paddingTop: 12, paddingBottom: 8 },
    row: { alignItems: 'center' },
    art: { width: 156, alignItems: 'center' },
    artSmall: { width: 140 },
    rowText: { flex: 1 },
    endRight: { paddingRight: 20 },
    endLeft: { paddingLeft: 20 },
    pair: { gap: 5 },
    pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 2 },
    buttons: { paddingHorizontal: 20, paddingTop: 8, gap: 12 },
});
