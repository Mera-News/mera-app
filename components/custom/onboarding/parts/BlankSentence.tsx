// The question: a sentence with a blank (30 pt, weight 600; RN has no 650). The translation places
// the blank with a `{blank}` token (decision 14). The blank always takes its own full-width line under
// the sentence text (owner: inline left too little room to type); any text
// after the token reads on the line after it.
// The blank is an underline (ink while focused) with a blinking ink caret while it waits (red read as an error);
// once focused the native caret takes over in the same colour. Screen readers get ONE labelled
// field: the sentence with the field's name in the blank's place.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { useTranslation } from 'react-i18next';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { GlowHere } from '@/components/custom/setup/SetupGlow';
import { useRestartHold } from '@/lib/app-restart';
import { useMotionAllowed } from '@/lib/motion-gate';
import { tint, useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';

export const BLANK_TOKEN = '{blank}';
const FONT = 30;
// 1.5 times the size: no script's marks (Devanagari matras, Thai vowels) are ever clipped.
const LINE = 45;
/** The largest text setting grows the sentence, the examples under it and the badge this far, no further (owner). */
export const SHEET_MAX_SCALE = 1.4;

/** The text before and after the blank. A template with no token puts the blank last. */
export function splitSentence(template: string): { before: string; after: string } {
    const [head, ...rest] = template.split(BLANK_TOKEN);
    return { before: (head ?? '').trim(), after: rest.join(' ').trim() };
}

/** The small line under a question's heading. */
export function SentenceHint({ children }: { children: string }) {
    const colors = useColors();
    const dir = useOnboardingDirection();
    return (
        <Text style={[styles.sub, { color: colors.ink2 }, dir.text]} maxFontSizeMultiplier={SHEET_MAX_SCALE}>
            {children}
        </Text>
    );
}

interface BlankSentenceProps extends Pick<TextInputProps, 'onFocus' | 'onBlur' | 'autoFocus' | 'returnKeyType' | 'autoCapitalize'> {
    template: string;
    /** The small line between the sentence and the blank. */
    sub?: string;
    value: string;
    onChangeText: (text: string) => void;
    /** The field's name for screen readers ("Country"). */
    fieldLabel: string;
    /** Shown faint in the empty blank (the rotating hint). */
    hint?: string;
    /** Drawn over the empty blank, where `hint` is (the cycling names). Touches pass through. */
    hintNode?: React.ReactNode;
    inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
    editable?: boolean;
    /** Drawn inside the blank before the field (Sources' publication chips). */
    lead?: React.ReactNode;
    testID?: string;
    /** Return and the round check both call it. */
    onSubmitEditing?: () => void;
    /** False while handing in would do nothing: the check then only puts the keyboard away, unfilled. */
    ready?: boolean;
}

export default function BlankSentence({
    template,
    sub,
    value,
    onChangeText,
    fieldLabel,
    hint,
    hintNode,
    inputRef,
    editable = true,
    lead,
    testID,
    onFocus,
    onBlur,
    onSubmitEditing,
    ready = true,
    returnKeyType,
    ...inputProps
}: BlankSentenceProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const [focused, setFocused] = React.useState(false);
    // iOS: React Native does not carry the return key over when it makes a recycled one-line field multiline, and
    // does not set it again while the value is the same. So it is set once the field is on screen: two updates
    // before that are mounted as one, and nothing changes.
    const [onScreen, setOnScreen] = React.useState(false);
    // Typed text is a draft: a Restart tap must not drop it (a no-op on the restart-blocked onboarding route).
    const filled = !!value.trim();
    useRestartHold(editable && filled, 'draft:blank-sentence', 'hard');
    const hands = filled && ready && !!onSubmitEditing;
    const { before, after } = splitSentence(template);
    const text = [styles.text, { color: colors.ink }, dir.text];
    const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

    return (
        <View style={styles.root} testID={testID}>
            {before ? (
                <Text style={text} maxFontSizeMultiplier={SHEET_MAX_SCALE} {...hidden} testID={testID ? `${testID}-text` : undefined}>
                    {before}
                </Text>
            ) : null}
            {sub ? <SentenceHint>{sub}</SentenceHint> : null}
            <View style={[styles.line, { flexDirection: dir.row }]} testID={testID ? `${testID}-line` : undefined}>
                <View
                    style={[styles.blank, { flexDirection: dir.row, borderBottomColor: focused ? colors.ink : colors.ink3 }]}
                    testID={testID ? `${testID}-blank` : undefined}
                >
                    <GlowHere level="marked" r={12} style={styles.glow} name="blank" />
                    {lead}
                    {!focused && !value && editable && !hintNode ? <Caret /> : null}
                    {hintNode ? (
                        <View pointerEvents="none" style={styles.hint} {...hidden}>
                            {hintNode}
                        </View>
                    ) : null}
                    <TextInput
                        ref={inputRef}
                        // Its own full-width line now: long text and hints wrap and the field grows,
                        // instead of scrolling out of view. Return still submits.
                        multiline
                        maxFontSizeMultiplier={SHEET_MAX_SCALE}
                        scrollEnabled={false}
                        submitBehavior="submit"
                        value={value}
                        onChangeText={onChangeText}
                        editable={editable}
                        placeholder={hint}
                        placeholderTextColor={colors.ink3}
                        // Android paints this as the highlight itself, so selected text stays readable under a tint.
                        selectionColor={Platform.OS === 'android' ? tint(colors.ink, 0.3) : colors.ink}
                        cursorColor={colors.ink}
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
                        onSubmitEditing={() => onSubmitEditing?.()}
                        {...inputProps}
                        onLayout={() => setOnScreen(true)}
                        returnKeyType={onScreen ? returnKeyType : undefined}
                    />
                </View>
                {editable ? (
                    <Pressable
                        // Not dismissing after the handler: the publication list closes on blur, and each handler
                        // puts the keyboard away itself once it takes the words.
                        onPress={() => (hands ? onSubmitEditing?.() : Keyboard.dismiss())}
                        disabled={!hands && !focused}
                        accessibilityRole="button"
                        // A field with nothing to hand in may share its screen with a Done button.
                        accessibilityLabel={onSubmitEditing ? t('common.done') : t('onboarding.v2.top.hideKeyboard')}
                        accessibilityState={{ disabled: !hands && !focused }}
                        style={styles.check}
                        testID={testID ? `${testID}-check` : undefined}
                    >
                        <View
                            style={[styles.circle, { borderColor: hands ? colors.ink : colors.ink3 }, hands && { backgroundColor: colors.ink }]}
                            testID={testID ? `${testID}-check-circle` : undefined}
                        >
                            <GlowHere level={hands ? 'marked' : null} r={20} style={styles.circleGlow} name="blankCheck" />
                            <MaterialIcons {...DECORATIVE_ICON_A11Y} name="check" size={22} color={hands ? colors.base : colors.ink3} />
                        </View>
                    </Pressable>
                ) : null}
            </View>
            {after ? (
                <Text style={text} maxFontSizeMultiplier={SHEET_MAX_SCALE} {...hidden}>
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
        // Two writes a second: an endless animation would redraw every frame while the page sits idle.
        let on = true;
        const timer = setInterval(() => {
            on = !on;
            opacity.value = on ? 1 : 0;
        }, 500);
        return () => clearInterval(timer);
    }, [motion, opacity]);
    const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
    return (
        <Animated.View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            pointerEvents="none"
            style={[styles.caret, { backgroundColor: colors.ink }, style]}
            testID="onboarding-caret"
        />
    );
}

const styles = StyleSheet.create({
    root: { gap: 8 },
    text: { fontSize: FONT, lineHeight: LINE, fontWeight: '600' },
    sub: { fontSize: 15, lineHeight: 22 },
    line: { alignItems: 'flex-end', gap: 12 },
    blank: { flex: 1, alignItems: 'center', borderBottomWidth: 2, gap: 6, flexWrap: 'wrap' },
    // Round the words and their underline.
    glow: { left: -6, right: -6, bottom: -2 },
    circleGlow: { top: -1.5, bottom: -1.5, left: -1.5, right: -1.5 },
    input: { flex: 1, minWidth: 80, fontSize: FONT, lineHeight: LINE, fontWeight: '600', paddingVertical: 2, paddingHorizontal: 0 },
    check: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    circle: { width: 40, height: 40, borderRadius: 20, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
    caret: { width: 2, height: FONT },
    hint: { position: 'absolute', left: 0, right: 0, bottom: 2 },
});
