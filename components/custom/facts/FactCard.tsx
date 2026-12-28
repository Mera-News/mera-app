// One fact on Profile. It answers "should I read anything here?": the fact, its unread stories as
// chips by level (never a zero), then one line. A new fact says how far it is instead.

import CardFrame from '@/components/custom/cards/CardFrame';
import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import StateGlyph from '@/components/custom/state-glyph/StateGlyph';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { Text } from '@/components/ui/text';
import { MAX_FONT_SCALE } from '@/lib/algorithms/policy';
import { formatTimeAgo } from '@/lib/algorithms/time-ago';
import { factEndsAt, factStartsAt, isFactWaiting } from '@/lib/database/services/fact-expiry';
import { factFeedLevel } from '@/lib/database/services/fact-service';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';
import { formatDayMonth } from '@/lib/stats/visited-publications';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { primaryStatement } from '@/lib/stores/fact-rows-selector';
import { useColors } from '@/lib/theme/tokens';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { appearIn, appearOut } from '@/components/ui/appear/presets';
import { APPEAR } from '@/components/ui/appear/tokens';
import type { FactProgress } from './fact-progress';
import type { FactStats } from './fact-stats';
import type { FactWork } from './fact-work';
import { sentenceCase } from './sentence-case';
import { useFactWork } from './use-fact-work';
import WorkBar from './WorkBar';

export interface FactCardProps {
    readonly fact: Fact;
    /** Null until the numbers are known. */
    readonly stats: FactStats | null;
    /** What Mera is doing on it now. */
    readonly work: FactWork;
    /** Its place in the list, so the bars of several new facts pass one after the other. */
    readonly lag?: number;
    /** Without it the card is not a button. */
    readonly onPress?: () => void;
    /** The title on one line and the remove button, nothing else. */
    readonly folded?: boolean;
    readonly onRemove: () => void;
    /** Set while the fact has no story yet (fact-progress). */
    readonly progress?: FactProgress | null;
    /** It waits for a feed sync and none is running. */
    readonly syncWaits?: boolean;
    /** Today's reading is used up and stories wait: when Mera reads again. */
    readonly readsAt?: string | null;
    readonly onRetry?: () => void;
    /** The card is on the visible page: a new step may be announced. */
    readonly announce?: boolean;
}

/** The line height of the card's last line. */
const LINE = 17;
const dayMs = (day: string) => new Date(`${day}T00:00:00`).getTime();

const FactCard: React.FC<FactCardProps> = ({ fact, stats, work, lag = 0, folded = false, onPress, onRemove, progress, syncWaits, readsAt, onRetry, announce }) => {
    // The record mutates in place: the compiler would cache what it read the first time.
    'use no memo';
    const { t } = useTranslation();
    const language = useAppLanguage();
    const dir = useOnboardingDirection();
    const c = useColors();
    const { fontScale } = useWindowDimensions();
    const title = sentenceCase(primaryStatement(fact.statement));
    const startsAt = isFactWaiting(fact) ? factStartsAt(fact) : null;
    const endsAt = factEndsAt(fact);
    const level = factFeedLevel(fact.metadata);
    const shown = startsAt ? null : stats;
    const unread = shown?.unread ?? 0;

    const chips = [
        { n: shown?.high ?? 0, text: 'factCard.high' as const, dot: c.accentMark },
        { n: shown?.medium ?? 0, text: 'factCard.medium' as const, dot: c.warning },
        { n: shown?.low ?? 0, text: 'factCard.low' as const, dot: c.ink3 },
    ]
        .filter((chip) => chip.n > 0)
        .map(({ n, text, dot }) => ({ words: t(text, { n }), dot }));
    const nothingNew = !!shown && unread === 0;
    const says = useFactWork({ fact, stats, work, progress, syncWaits, readsAt });
    const { step } = says;
    // Reading, queued to be read, or having its reason written.
    const atWork = !step && !readsAt && says.words !== null;
    const noneScored = atWork && unread > 0 && chips.length === 0;
    const busy = step === 'offline' || step === 'finding' || step === 'fetching';
    const stepWords = step ? says.words : null;
    // What a screen reader hears: once per step, and only on a card that was seen working.
    const words = stepWords ?? (noneScored ? says.words : null);
    const worked = useRef(false);
    const heard = useRef<string | null>(null);
    useEffect(() => {
        if (busy) worked.current = true;
        if (folded || !announce || !worked.current || !words || words === heard.current) return;
        heard.current = words;
        AccessibilityInfo.announceForAccessibility(words);
    }, [folded, announce, busy, words]);
    // Only a step that changes fades in; a row that mounts is drawn at rest.
    const [firstStep] = useState(step ?? (noneScored ? 'work' : null));
    const retry = !folded && step === 'failed' && onRetry ? { name: 'retry', label: t('trackedStories.tryAgain'), onPress: onRetry } : undefined;

    // "Just now" stands alone elsewhere; inside this line it takes a small letter, unless it leads it (tr).
    const timed = (key: 'factCard.newest' | 'factCard.lastNew', ms: number | null) => {
        if (ms === null) return null;
        const time = formatTimeAgo(t, ms);
        const text = t(key, { time });
        return text.startsWith(time) ? text : t(key, { time: time.charAt(0).toLowerCase() + time.slice(1) });
    };
    const scope =
        level === 'high'
            ? t('factCard.highOnly')
            : level === 'medium'
              ? t('factCard.mediumUp')
              : shown?.topics
                ? t('you.profile.topicCount', { count: shown.topics })
                : null;
    const ends = endsAt ? t('factCard.ends', { date: formatDayMonth(dayMs(endsAt), language) }) : null;
    let parts: (string | null)[] = [];
    if (step) {
        parts = [];
    } else if (startsAt) {
        parts = [t('you.fact.starts.on', { date: formatDayMonth(dayMs(startsAt), language) })];
    } else if (shown && readsAt && unread > 0) {
        parts = [t('factCard.unread', { n: unread }), says.words, ends];
    } else if (shown) {
        const fresh = nothingNew
            ? timed('factCard.lastNew', shown.lastNewMs)
            : noneScored
              ? null
              : atWork
                ? says.words
                : endsAt
                  ? null
                  : timed('factCard.newest', shown.newestMs);
        parts = [unread > 0 ? t('factCard.unread', { n: unread }) : null, fresh, scope, ends];
    }
    const line = parts.filter(Boolean).join(' · ');
    const second = stepWords
        ? [stepWords]
        : noneScored
        ? [says.words]
        : nothingNew
          ? [t('factCard.nothingNew')]
          : chips.map((chip) => chip.words);
    const remove = t('articleFeedback.actionDeleteFact');
    const glyph = (size: 14 | 16, color: string) =>
        says.glyph ? (
            <StateGlyph testID={`fact-card-glyph-${fact.id}`} kind={says.glyph} size={size} color={color} moving={says.moving} />
        ) : null;
    // The grey line draws the glyph just before the words it belongs to.
    const at = atWork && !noneScored ? parts.filter(Boolean).indexOf(says.words) : -1;
    const small = { color: c.ink3, fontSize: 12, lineHeight: LINE };
    const middle = { color: c.ink2, fontSize: 14, lineHeight: 19 };

    return (
        <CardFrame
            question="facts"
            label={folded ? title : [title, ...second, line].filter(Boolean).join(', ')}
            onPress={onPress}
            onRemove={onRemove}
            removeLabel={`${remove}, ${title}`}
            removeActionName={remove}
            removeTestID={`fact-card-remove-${fact.id}`}
            testID={`fact-card-${fact.id}`}
            extraAction={retry}
            edge={<WorkBar mode={folded ? 'none' : work.bar} share={work.share} lag={lag} />}
        >
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                <TranslatableDynamic
                    text={title}
                    numberOfLines={folded ? 1 : 2}
                    style={{ color: c.ink, fontSize: 17, lineHeight: 23, fontWeight: '600', ...dir.text }}
                />
                {folded || startsAt ? null : step || noneScored ? (
                    // A step that changes hands over: the old one fades out, then the new one in.
                    <Animated.View
                        key={step ?? 'work'}
                        entering={(step ?? 'work') !== firstStep ? appearIn().delay(APPEAR.out) : undefined}
                        exiting={appearOut()}
                        testID={`fact-card-chips-${fact.id}`}
                        style={[styles.row, { flexDirection: dir.row }]}
                    >
                        {glyph(16, c.ink2)}
                        <Text style={[busy || !step ? middle : small, styles.words, !!step && !busy && styles.sentence, dir.text]}>
                            {words}
                        </Text>
                    </Animated.View>
                ) : nothingNew ? (
                    <View testID={`fact-card-chips-${fact.id}`} style={[styles.row, { flexDirection: dir.row }]}>
                        <Text style={[middle, dir.text]}>{t('factCard.nothingNew')}</Text>
                    </View>
                ) : ( // Unread, none scored, not reading: the row stays, empty, so the list never jumps.
                    <View testID={`fact-card-chips-${fact.id}`} style={[styles.row, { flexDirection: dir.row }]}>
                        {chips.map((chip) => (
                            <View
                                key={chip.words}
                                style={[styles.chip, { flexDirection: dir.row, borderColor: c.line, backgroundColor: c.base }]}
                            >
                                <View style={[styles.dot, { backgroundColor: chip.dot }]} />
                                <Text style={{ color: c.ink, fontSize: 13, lineHeight: 18 }}>{chip.words}</Text>
                            </View>
                        ))}
                    </View>
                )}
                {folded ? null : retry ? (
                    <Pressable
                        onPress={retry.onPress}
                        // A button card is one screen reader element: it offers this as its action.
                        accessible={!onPress}
                        accessibilityRole="button"
                        accessibilityLabel={retry.label}
                        testID={`fact-card-retry-${fact.id}`}
                        // The 44pt frame takes only the height of the line it replaces, at any text size.
                        style={[
                            styles.retry,
                            {
                                alignSelf: dir.flip ? 'flex-end' : 'flex-start',
                                marginVertical: (LINE * Math.min(fontScale, MAX_FONT_SCALE.content) - 44) / 2,
                            },
                        ]}
                    >
                        <View style={[styles.chip, { borderColor: c.line, backgroundColor: c.base }]}>
                            <Text style={{ color: c.ink, fontSize: 13, lineHeight: 18, fontWeight: '600' }}>{retry.label}</Text>
                        </View>
                    </Pressable>
                ) : (
                    // Kept empty while a step shows, so the card never changes height.
                    at < 0 ? (
                        <Text testID={`fact-card-line-${fact.id}`} numberOfLines={1} style={[small, styles.line, dir.text]}>
                            {line}
                        </Text>
                    ) : (
                        <View testID={`fact-card-line-${fact.id}`} style={[styles.glyphLine, { flexDirection: dir.row }]}>
                            {at > 0 ? <Text style={[small, dir.text]}>{`${parts.filter(Boolean).slice(0, at).join(' · ')} · `}</Text> : null}
                            {glyph(14, c.ink3)}
                            <Text numberOfLines={1} style={[small, styles.words, dir.text, says.glyph ? styles.afterGlyph : null]}>
                                {parts.filter(Boolean).slice(at).join(' · ')}
                            </Text>
                        </View>
                    )
                )}
            </View>
        </CardFrame>
    );
};

const styles = StyleSheet.create({
    row: { flexWrap: 'wrap', alignItems: 'center', gap: 6, minHeight: 28 },
    chip: {
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        minHeight: 28,
        paddingHorizontal: 10,
        borderRadius: 14,
        borderWidth: StyleSheet.hairlineWidth,
    },
    dot: { width: 7, height: 7, borderRadius: 4 },
    words: { flexShrink: 1 },
    // A second line (de, fr, el, is) fits the row's 28 without cutting; larger text grows the card.
    sentence: { marginVertical: -3 },
    line: { minHeight: LINE },
    glyphLine: { minHeight: LINE, alignItems: 'center' },
    afterGlyph: { marginStart: 4 },
    retry: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
});

export default FactCard;
