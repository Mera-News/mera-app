// Example sentences under the empty "About me:" blank: the start in ink, an example ending in grey. Five
// show and one line changes at a time: the endings first, then the other four starts, then the first five
// again; then it rests. A touch stops it. With motion off or a screen reader on, every start shows at once,
// still. A tap puts only the start in the field: an ending is someone else's fact. The pinned "I live in
// <place>" is the reader's own, so it is all ink and goes in whole.
import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';

import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { BLANK_TOKEN, SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';
import { lineMotion } from '@/components/custom/floating-chat/ChatSample';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

const KEYS = [
    'sheets.starters.travel',
    'sheets.starters.commute',
    'sheets.starters.have',
    'sheets.starters.drive',
    'sheets.starters.club',
    'sheets.starters.fly',
    'sheets.starters.phone',
    'sheets.starters.train',
    'sheets.starters.grow',
    'sheets.starters.work',
    'sheets.starters.study',
] as const;
/** Asked only while no home is on file. */
const LIVE = 'onboarding.v2.country.sentence';
type StarterKey = (typeof KEYS)[number] | typeof LIVE;
const SHOWN = 5;
/** The order the rows change in, so no two neighbours swap back to back: five rows, or four under the
 * pinned line. */
const ORDER = [2, 0, 3, 1, 4];
const ORDER_PINNED = [1, 3, 0, 2];
const STEP_MS = 1800;
const ENDINGS = ['a', 'b', 'c', 'd'] as const;

/** What a start puts in the field, and where the cursor goes: the blank's place in the sentence. */
export function starterText(template: string): { value: string; cursor: number } {
    const at = template.indexOf(BLANK_TOKEN);
    const value = template.replace(BLANK_TOKEN, '');
    return { value, cursor: at < 0 ? value.length : at };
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

/** Each move is one row changing: which row, to which start, with which ending. */
function planMoves(first: readonly StarterKey[], rest: readonly StarterKey[], path: readonly number[]) {
    /** The next rows to change: there and back, starting at the end that is not beside the last one. */
    let last = -9;
    const take = (count: number) => {
        const from = Math.abs(last - path[0]) === 1 ? [...path].reverse() : path;
        const slots = [...from, ...[...from].reverse()].slice(0, count);
        last = slots[slots.length - 1];
        return slots;
    };
    const turn = (n: number) => take(first.length).map((slot) => ({ slot, key: first[slot], n }));
    return [
        ...turn(1),
        ...take(rest.length).map((slot, k) => ({ slot, key: rest[k], n: 0 })),
        ...turn(2),
        ...turn(3),
    ];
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
    const keys: StarterKey[] = hasHome || pinned ? [...KEYS] : [LIVE, ...KEYS];
    const shown = pinned ? SHOWN - 1 : SHOWN;
    const first = keys.slice(0, shown);
    const rest = keys.slice(shown);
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
                const current = n % (endings.length || 1);
                const line = (ending: string | undefined, start: string, end: string) =>
                    ending ? (
                        <>
                            {head}
                            <Text style={{ color: end }}>{ending}</Text>
                            {tail}
                        </>
                    ) : (
                        `${head}${tail}`.trim()
                    );
                const text = [styles.text, { color: colors.ink }, dir.text];
                // Two copies of the sentence, one inking the start and one the ending, so the start stands
                // still while the ending changes and the text itself does the wrapping.
                const layered = motion && key !== LIVE && endings.length > 0;
                // Words after the blank move with the ending, so then the whole row changes.
                const startKey = tail.trim() ? `${key}-${n}` : key;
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
                        {layered ? (
                            <View>
                                <Animated.View key={startKey} entering={step > 0 ? entering : undefined} exiting={exiting} style={styles.sizer}>
                                    {/* Every ending takes its room, so the row keeps its height as they change. */}
                                    {endings.map((ending, k) => (
                                        <Text key={k} maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[text, styles.stacked, k !== current && styles.unseen]}>
                                            {line(ending, colors.ink, 'transparent')}
                                        </Text>
                                    ))}
                                </Animated.View>
                                <Animated.View key={`${key}-${n}-end`} entering={step > 0 ? entering : undefined} exiting={exiting} style={styles.over}>
                                    <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[text, { color: 'transparent' }]}>
                                        {line(endings[current], 'transparent', colors.ink3)}
                                    </Text>
                                </Animated.View>
                            </View>
                        ) : (
                            <Animated.View key={key} entering={step > 0 ? entering : undefined} exiting={step > 0 ? exiting : undefined}>
                                <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={text}>
                                    {line(endings[current], colors.ink, colors.ink3)}
                                </Text>
                            </Animated.View>
                        )}
                    </Pressable>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    label: { fontSize: 13, lineHeight: 19, fontWeight: '600', marginBottom: 4 },
    row: { minHeight: 44, justifyContent: 'center' },
    text: { fontSize: 18, lineHeight: 27, fontWeight: '500' },
    sizer: { flexDirection: 'row' },
    stacked: { width: '100%', marginEnd: '-100%' },
    unseen: { opacity: 0 },
    over: { position: 'absolute', top: 0, left: 0, right: 0 },
});
