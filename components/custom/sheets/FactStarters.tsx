// Example sentences under the empty "What should Mera know?" blank: the start in ink, an example ending in
// grey. Five show and one whole line changes at a time, to the start that has been away longest and keeps
// one or two subjects on show; after two rounds of every start it rests. A touch stops it. With motion off or a screen reader on, every start shows at once,
// still. A tap puts only the start in the field: an ending is someone else's fact. The pinned "I live in
// <place>" is the reader's own, so it is all ink and goes in whole.
import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';

import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { BLANK_TOKEN, SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';
import { lineMotion } from '@/components/custom/floating-chat/ChatSample';
import { STARTERS, SUBJECTS } from '@/components/custom/floating-chat/chat-samples';
import { GlowHere } from '@/components/custom/setup/SetupGlow';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

const KEYS = STARTERS.map((s) => `sheets.starters.${s}` as const);
const isSubject = (key: string) => SUBJECTS.some((s) => key === `sheets.starters.${s}`);
/** Asked only while no home is on file. */
const LIVE = 'onboarding.v2.country.sentence';
type StarterKey = (typeof KEYS)[number] | typeof LIVE;
const SHOWN = 5;
/** The order the rows change in, over and over, so no two neighbours swap back to back: five rows, or four
 * under the pinned line (there and back, as no loop of four keeps neighbours apart). */
const ORDER = [2, 0, 3, 1, 4];
const ORDER_PINNED = [1, 3, 0, 2, 0, 3];
const STEP_MS = 1800;
const ENDINGS = ['a', 'b', 'c', 'd'] as const;

/** What a start puts in the field, and where the cursor goes. It stops at the blank (owner): words after it, as in
 * Hindi, made an unfilled sentence look finished. A blank that comes first keeps them, or the tap would add nothing. */
export function starterText(template: string): { value: string; cursor: number } {
    const at = template.indexOf(BLANK_TOKEN);
    const head = template.slice(0, at);
    if (at >= 0 && head.trim()) return { value: head, cursor: at };
    const value = template.replace(BLANK_TOKEN, '');
    return { value, cursor: at < 0 ? value.length : 0 };
}

/** Every start as the field would hold it, trimmed: a start alone is not yet a fact. */
export function useStarterStarts(): readonly string[] {
    const { t } = useTranslation();
    return ([...KEYS, LIVE] as StarterKey[]).map((k) => starterText(t(k)).value.trim());
}

type Row = { key: StarterKey; n: number };

interface Props {
    hasHome: boolean;
    /** Where news was asked from: with no home, "I live in <place>" leads and stays. */
    place?: string;
    /** Kept mounted while hidden, so a round that has rested stays rested. */
    hidden: boolean;
    /** The field's name, said where the gap is. */
    fieldLabel: string;
    onPick: (value: string, cursor: number) => void;
}

/** Each move is one row changing to the start that has been away longest, with its next ending. */
function planMoves(first: readonly StarterKey[], rest: readonly StarterKey[], path: readonly number[]) {
    const shown: Row[] = first.map((key) => ({ key, n: 0 }));
    const away: Row[] = rest.map((key) => ({ key, n: 0 }));
    return Array.from({ length: 2 * (first.length + rest.length) }, (_, i) => {
        const slot = path[i % path.length];
        const others = shown.filter((row, at) => at !== slot && isSubject(row.key)).length;
        const [next] = away.splice(away.findIndex((row) => [1, 2].includes(others + Number(isSubject(row.key)))), 1);
        away.push({ key: shown[slot].key, n: shown[slot].n + 1 });
        shown[slot] = next;
        return { slot, ...next };
    });
}

export default function FactStarters({ hasHome, place, hidden, fieldLabel, onPick }: Props) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const allowed = useMotionAllowed();
    const [screenReader, setScreenReader] = useState(false);
    useEffect(() => {
        void AccessibilityInfo.isScreenReaderEnabled().then(setScreenReader, () => undefined);
        const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setScreenReader);
        return () => sub?.remove();
    }, []);
    const motion = allowed && !screenReader;
    const [step, setStep] = useState(0);
    const [stopped, setStopped] = useState(false);

    const [pressed, setPressed] = useState<number | null>(null);

    const pinned = !hasHome && !!place;
    const everyday = KEYS.filter((k) => !isSubject(k));
    const starts: StarterKey[] = hasHome || pinned ? everyday : [LIVE, ...everyday];
    const shown = pinned ? SHOWN - 1 : SHOWN;
    // One subject among the first shown, the others waiting their turn.
    const [subject, ...subjects] = KEYS.filter(isSubject);
    const first = [...starts.slice(0, shown - 1), subject];
    const rest = [...starts.slice(shown - 1), ...subjects];
    const keys = [...first, ...rest];
    const moves = planMoves(first, rest, pinned ? ORDER_PINNED : ORDER);
    const moving = motion && !hidden && !stopped && step < moves.length;
    useEffect(() => {
        if (!moving) return undefined;
        const timer = setTimeout(() => setStep((n) => n + 1), STEP_MS);
        return () => clearTimeout(timer);
    }, [moving, step]);
    if (hidden) return null;

    const turning: Row[] = (motion ? first : keys).map((key) => ({ key, n: 0 }));
    if (motion) for (const m of moves.slice(0, step)) turning[m.slot] = { key: m.key, n: m.n };
    const rows: Row[] = pinned ? [{ key: LIVE, n: 0 }, ...turning] : turning;
    const { entering, exiting } = lineMotion(true);

    /** Missing until the texts are translated, and for "I live in": the start then stands alone. */
    const endingsOf = (key: StarterKey): string[] => {
        if (key === LIVE) return [];
        const name = key.slice(key.lastIndexOf('.') + 1);
        return ENDINGS.map((e) => t(`sheets.starterEnds.${name}.${e}` as never, { defaultValue: '' }) as string).filter(Boolean);
    };

    return (
        <View testID="fact-starters">
            <GlowHere level="next" r={16} style={styles.glow} name="rows" />
            <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.label, { color: colors.ink3 }, dir.text]}>
                {t('chatSample.profileLabel')}
            </Text>
            {rows.map(({ key, n }, i) => {
                const own = key === LIVE && pinned;
                const template = own ? t(key).replace(BLANK_TOKEN, () => place) : t(key);
                const { value, cursor } = starterText(template);
                // The ending sits where the translation put the blank: front, middle or end.
                const at = template.indexOf(BLANK_TOKEN);
                const head = at < 0 ? `${template} ` : template.slice(0, at);
                const tail = at < 0 ? '' : template.slice(at + BLANK_TOKEN.length);
                const endings = endingsOf(key);
                const ending = endings[n % (endings.length || 1)];
                return (
                    <Pressable
                        key={i}
                        // On touch down, so the row cannot change under the finger.
                        onPressIn={() => {
                            setStopped(true);
                            setPressed(i);
                        }}
                        onPressOut={() => setPressed(null)}
                        onPress={() => onPick(value, cursor)}
                        accessibilityRole="button"
                        accessibilityLabel={own ? template : [head.trim(), fieldLabel, tail.trim()].filter(Boolean).join(' ')}
                        accessibilityHint={own ? undefined : (t('sheets.starterHint' as never, { defaultValue: '' }) as string)}
                        // A style function on Pressable is dropped on device here, hence the state.
                        style={[styles.row, pressed === i && { backgroundColor: colors.surface }]}
                        testID={`fact-starter-${i}`}
                    >
                        <Animated.View key={key} entering={step > 0 ? entering : undefined} exiting={exiting}>
                            <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.text, { color: colors.ink }, dir.text]}>
                                {ending ? (
                                    <>
                                        {head}
                                        <Text style={{ color: colors.ink3 }}>{ending}</Text>
                                        {tail}
                                    </>
                                ) : (
                                    `${head}${tail}`.trim()
                                )}
                            </Text>
                        </Animated.View>
                    </Pressable>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    // The rows have no side padding: the light keeps clear of the words.
    glow: { left: -10, right: -10, top: -6 },
    label: { fontSize: 13, lineHeight: 19, fontWeight: '600', marginBottom: 4 },
    row: { minHeight: 44, justifyContent: 'center' },
    text: { fontSize: 18, lineHeight: 27, fontWeight: '500' },
});
