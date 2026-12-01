// The question: a sentence with a blank (30 pt, weight 600; RN has no 650). The translation places
// the blank with a `{blank}` token (decision 14). The blank always takes its own full-width line under
// the sentence text, the round arrow at its end (owner: inline left too little room to type); any text
// after the token reads on the line after it.
// The blank is an underline (accent while focused) with a blinking accent caret while it waits;
// once focused the native caret takes over in the same colour. Screen readers get ONE labelled
// field: the sentence with the field's name in the blank's place.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { useTranslation } from 'react-i18next';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import RoundButton from './RoundButton';

export const BLANK_TOKEN = '{blank}';
const FONT = 30;
// 1.5 times the size: no script's marks (Devanagari matras, Thai vowels) are ever clipped.
const LINE = 45;

/** The text before and after the blank. A template with no token puts the blank last. */
export function splitSentence(template: string): { before: string; after: string } {
    const [head, ...rest] = template.split(BLANK_TOKEN);
    return { before: (head ?? '').trim(), after: rest.join(' ').trim() };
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
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const [focused, setFocused] = React.useState(false);
    const { before, after } = splitSentence(template);
    const text = [styles.text, { color: colors.ink }, dir.text];
    const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

    return (
        <View style={styles.root} testID={testID}>
            {before ? (
                <Text style={text} {...hidden} testID={testID ? `${testID}-text` : undefined}>
                    {before}
                </Text>
            ) : null}
            <View style={[styles.line, { flexDirection: dir.row }]}>
                <View
                    style={[styles.blank, { flexDirection: dir.row, borderBottomColor: focused ? colors.accentMark : colors.ink3 }]}
                    testID={testID ? `${testID}-blank` : undefined}
                >
                    {lead}
                    {!focused && !value && editable ? <Caret /> : null}
                    <TextInput
                        ref={inputRef}
                        // Its own full-width line now: long text and hints wrap and the field grows,
                        // instead of scrolling out of view. Return still submits.
                        multiline
                        scrollEnabled={false}
                        submitBehavior="submit"
                        value={value}
                        onChangeText={onChangeText}
                        editable={editable}
                        placeholder={hint}
                        placeholderTextColor={colors.ink3}
                        selectionColor={colors.accentMark}
                        cursorColor={colors.accentMark}
                        accessibilityLabel={[before, fieldLabel, after].filter(Boolean).join(' ')}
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
                {focused ? (
                    <Pressable
                        onPress={Keyboard.dismiss}
                        accessibilityRole="button"
                        accessibilityLabel={t('onboarding.v2.top.hideKeyboard')}
                        style={styles.hide}
                        testID={testID ? `${testID}-hide-keyboard` : undefined}
                    >
                        <MaterialIcons {...DECORATIVE_ICON_A11Y} name="keyboard-hide" size={24} color={colors.ink2} />
                    </Pressable>
                ) : null}
                {submit ? (
                    <RoundButton
                        onPress={submit.onPress}
                        enabled={submit.enabled}
                        label={submit.label}
                        hint={submit.hint}
                        icon={submit.icon}
                        testID={testID ? `${testID}-submit` : undefined}
                    />
                ) : null}
            </View>
            {after ? (
                <Text style={text} {...hidden}>
                    {after}
                </Text>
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
    root: { gap: 8 },
    text: { fontSize: FONT, lineHeight: LINE, fontWeight: '600' },
    line: { alignItems: 'flex-end', gap: 12 },
    blank: { flex: 1, alignItems: 'center', borderBottomWidth: 2, gap: 6, flexWrap: 'wrap' },
    input: { flex: 1, minWidth: 80, fontSize: FONT, lineHeight: LINE, fontWeight: '600', paddingVertical: 2, paddingHorizontal: 0 },
    hide: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    caret: { width: 2, height: FONT },
});
