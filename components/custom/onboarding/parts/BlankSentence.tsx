// The question: a sentence with a blank (30 pt, weight 600; RN has no 650). The translation places
// the blank with a `{blank}` token (decision 14), so the field can sit anywhere in the sentence. The
// words wrap word by word, and the round arrow wraps onto its own line when it has to (decision 16).
// The blank is an underline (accent while focused) with a blinking accent caret while it waits;
// once focused the native caret takes over in the same colour. Screen readers get ONE labelled
// field: the sentence with the field's name in the blank's place.
import React, { useEffect } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import RoundButton from './RoundButton';

export const BLANK_TOKEN = '{blank}';
const FONT = 30;
const LINE = 38;

/** The words before and after the blank. A template with no token puts the blank last. */
export function splitSentence(template: string): { before: string[]; after: string[] } {
    const [head, ...rest] = template.split(BLANK_TOKEN);
    const words = (s: string) => s.split(/\s+/).filter(Boolean);
    return { before: words(head ?? ''), after: words(rest.join(' ')) };
}

interface BlankSentenceProps extends Pick<TextInputProps, 'onFocus' | 'onBlur' | 'autoFocus' | 'returnKeyType' | 'autoCapitalize' | 'onSubmitEditing'> {
    template: string;
    value: string;
    onChangeText: (text: string) => void;
    /** The field's name for screen readers ("Country"). */
    fieldLabel: string;
    /** Shown faint in the empty blank (the rotating hint). */
    hint?: string;
    inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
    editable?: boolean;
    /** Drawn inside the blank before the field (Sources' publication chips). */
    lead?: React.ReactNode;
    /** The round arrow; omitted: no arrow. */
    submit?: { onPress: () => void; enabled: boolean; label: string; hint?: string; icon?: 'arrow-forward' | 'arrow-upward' };
    testID?: string;
}

export default function BlankSentence({
    template,
    value,
    onChangeText,
    fieldLabel,
    hint,
    inputRef,
    editable = true,
    lead,
    submit,
    testID,
    onFocus,
    onBlur,
    ...inputProps
}: BlankSentenceProps) {
    const colors = useColors();
    const dir = useOnboardingDirection();
    const [focused, setFocused] = React.useState(false);
    const { before, after } = splitSentence(template);
    const word = [styles.word, { color: colors.ink }, dir.text];

    return (
        <View style={[styles.wrap, { flexDirection: dir.row }]} testID={testID}>
            {before.map((w, i) => (
                <Text key={`b${i}`} style={word} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    {w}
                </Text>
            ))}
            <View style={[styles.blank, { flexDirection: dir.row, borderBottomColor: focused ? colors.accentMark : colors.ink3 }]}>
                {lead}
                {!focused && !value && editable ? <Caret /> : null}
                <TextInput
                    ref={inputRef}
                    value={value}
                    onChangeText={onChangeText}
                    editable={editable}
                    placeholder={hint}
                    placeholderTextColor={colors.ink3}
                    selectionColor={colors.accentMark}
                    cursorColor={colors.accentMark}
                    accessibilityLabel={[...before, fieldLabel, ...after].join(' ')}
                    onFocus={(e) => {
                        setFocused(true);
                        onFocus?.(e);
                    }}
                    onBlur={(e) => {
                        setFocused(false);
                        onBlur?.(e);
                    }}
                    style={[styles.input, { color: colors.ink }, dir.text]}
                    testID={testID ? `${testID}-input` : undefined}
                    {...inputProps}
                />
            </View>
            {after.map((w, i) => (
                <Text key={`a${i}`} style={word} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    {w}
                </Text>
            ))}
            {submit ? (
                <View style={styles.arrow}>
                    <RoundButton
                        onPress={submit.onPress}
                        enabled={submit.enabled}
                        label={submit.label}
                        hint={submit.hint}
                        icon={submit.icon}
                        testID={testID ? `${testID}-submit` : undefined}
                    />
                </View>
            ) : null}
        </View>
    );
}

/** The waiting caret. Blinks only where motion is allowed (Lite and Reduce Motion: steady). */
function Caret() {
    const colors = useColors();
    const motion = useMotionAllowed();
    const opacity = useSharedValue(1);
    useEffect(() => {
        if (!motion) {
            opacity.value = 1;
            return;
        }
        opacity.value = withRepeat(withSequence(withTiming(0, { duration: 500 }), withTiming(1, { duration: 500 })), -1);
        return () => cancelAnimation(opacity);
    }, [motion, opacity]);
    const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
    return (
        <Animated.View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            pointerEvents="none"
            style={[styles.caret, { backgroundColor: colors.accentMark }, style]}
            testID="onboarding-caret"
        />
    );
}

const styles = StyleSheet.create({
    wrap: { flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 8, rowGap: 4 },
    word: { fontSize: FONT, lineHeight: LINE, fontWeight: '600' },
    blank: { flexGrow: 1, minWidth: 140, alignItems: 'center', borderBottomWidth: 2, gap: 6, flexWrap: 'wrap' },
    input: { flex: 1, minWidth: 80, fontSize: FONT, lineHeight: LINE, fontWeight: '600', paddingVertical: 2, paddingHorizontal: 0 },
    caret: { width: 2, height: FONT },
    arrow: { marginStart: 4 },
});
