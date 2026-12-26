// Fill-in-the-blank starts under the empty "About me:" blank. Five show; one changes every 3 seconds, in
// place, until each of the rest has had a turn and the first five are back. A touch stops it. With motion
// off or a screen reader on, every start shows at once, still.
import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';

import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { BLANK_TOKEN, SHEET_MAX_SCALE, splitSentence } from '@/components/custom/onboarding/parts/BlankSentence';
import { appearIn } from '@/components/ui/appear/presets';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

const KEYS = [
    'sheets.starters.work',
    'sheets.starters.study',
    'sheets.starters.commute',
    'sheets.starters.club',
    'sheets.starters.travel',
    'sheets.starters.workIn',
    'sheets.starters.from',
    'sheets.starters.rent',
    'sheets.starters.own',
] as const;
/** Asked only while no home is on file. */
const LIVE = 'onboarding.v2.country.sentence';
type StarterKey = (typeof KEYS)[number] | typeof LIVE;
const SHOWN = 5;
/** The order the rows change in, so no two neighbours swap back to back. */
const ORDER = [2, 0, 4, 1, 3];
const STEP_MS = 3000;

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

    const pinned = !hasHome && !!place;
    const keys: StarterKey[] = hasHome || pinned ? [...KEYS] : [LIVE, ...KEYS];
    const shown = pinned ? SHOWN - 1 : SHOWN;
    const order = ORDER.filter((i) => i < shown);
    const rest = keys.slice(shown);
    const total = rest.length + Math.min(rest.length, shown);
    const moving = motion && !hidden && !stopped && step < total;
    useEffect(() => {
        if (!moving) return undefined;
        const timer = setTimeout(() => setStep((n) => n + 1), STEP_MS);
        return () => clearTimeout(timer);
    }, [moving, step]);
    if (hidden) return null;

    const turning: StarterKey[] = motion ? keys.slice(0, shown) : [...keys];
    if (motion) {
        for (let k = 0; k < Math.min(step, rest.length); k++) turning[order[k]] = rest[k];
        for (let k = 0; k < step - rest.length; k++) turning[order[k]] = keys[order[k]];
    }
    const rows: StarterKey[] = pinned ? [LIVE, ...turning] : turning;

    return (
        <View testID="fact-starters">
            {rows.map((key, i) => {
                const template = key === LIVE && pinned ? t(key).replace(BLANK_TOKEN, () => place) : t(key);
                const { before, after } = splitSentence(template);
                const { value, cursor } = starterText(template);
                return (
                    <Pressable
                        key={i}
                        // On touch down, so the row cannot change under the finger.
                        onPressIn={() => setStopped(true)}
                        onPress={() => {
                            onPick(value, cursor);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={[before, key === LIVE && pinned ? '' : fieldLabel, after].filter(Boolean).join(' ')}
                        style={[styles.row, { borderBottomColor: colors.line }]}
                        testID={`fact-starter-${i}`}
                    >
                        <Animated.View key={key} entering={step > 0 ? appearIn() : undefined} style={[styles.words, { flexDirection: dir.row }]}>
                            {before ? <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.text, { color: colors.ink }, dir.text]}>{before}</Text> : null}
                            {key === LIVE && pinned ? null : <View style={[styles.blank, { borderBottomColor: colors.ink3 }]} />}
                            {after ? <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.text, { color: colors.ink }, dir.text]}>{after}</Text> : null}
                        </Animated.View>
                    </Pressable>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    row: { minHeight: 52, justifyContent: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
    words: { flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 6 },
    text: { fontSize: 17, lineHeight: 24 },
    blank: { width: 56, height: 20, borderBottomWidth: 1.5 },
});
