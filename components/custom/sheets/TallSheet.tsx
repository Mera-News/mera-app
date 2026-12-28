// The app's sheet (owner): it opens just under the status bar, its content scrolls in its own area and
// stays above the keyboard, and its buttons sit in a pinned footer. Swipe down from the grab strip or the
// top of the content, the scrim or Back close it. `short` is the one exception (a question with two buttons): it sits at the
// bottom at its natural height. The Add a fact and Follow a story sheets build on it.
import { MaterialIcons } from '@expo/vector-icons';
import React, { createContext } from 'react';
import { I18nManager, Pressable, StyleSheet, Text, View } from 'react-native';

import { chatCardStyles } from '@/components/custom/floating-chat/card-style';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';
import { BottomSheet, BottomSheetScrollView, useSheetBottomPadding } from '@/components/ui/bottom-sheet';
import { NoTopEdgeBlur } from '@/components/ui/no-top-edge-blur';
import { themedStyles, useColors } from '@/lib/theme/tokens';

const SIDE = 20;
/** Under the body's content, above the buttons or the sheet's own bottom padding. */
const BODY_END = 16;

/** The free space under the body's content: what fills the sheet takes it back to reach the edge (NewsRun). */
export const SheetBodyEnd = createContext(0);

export interface TallSheetProps {
    visible: boolean;
    onClose: () => void;
    /** The sheet is fully gone: clear what it showed here, never on close. */
    onClosed?: () => void;
    /** Pinned under the scrolling body (the sheet's buttons). */
    footer?: React.ReactNode;
    /** Pinned above the footer's row, full width (a follow sheet's "Keep articles for"). */
    footerTop?: React.ReactNode;
    /** At the bottom at its natural height, no scrolling body. */
    short?: boolean;
    /** Over the sheet, at its own place in the window (setup's card). */
    overlay?: React.ReactNode;
    /** The room the body leaves under its last line for the overlay. */
    overlayRoom?: number;
    testID: string;
    children: React.ReactNode;
}

export default function TallSheet({ visible, onClose, onClosed, footer, footerTop, short, overlay, overlayRoom, testID, children }: TallSheetProps) {
    const styles = useStyles();
    // With no buttons the body itself runs to the screen's bottom edge and its content rests where it did.
    const edge = useSheetBottomPadding();
    const bleeds = !footer && !footerTop;
    const bodyEnd = overlayRoom || (bleeds ? BODY_END + edge : BODY_END);
    return (
        <BottomSheet open={visible} onClose={onClose} onClosed={onClosed} fullHeight={!short} avoidKeyboard dragHandleOnly overlay={overlay} testID={testID}>
            {short ? (
                // A short sheet's content already has the kit's 20pt sides.
                <View>{children}</View>
            ) : (
                <BottomSheetScrollView
                    style={[styles.body, bleeds && { marginBottom: -edge }]}
                    contentContainerStyle={[styles.bodyContent, { paddingBottom: bodyEnd }]}
                    keyboardShouldPersistTaps="handled"
                    // Scroll ticks (translated lines translate once seen) come from BottomSheetScrollView.
                    testID={`${testID}-body`}
                >
                    {/* iOS 26 blurs this body's top once its keyboard has gone, and the blur stays. */}
                    <NoTopEdgeBlur />
                    <SheetBodyEnd.Provider value={bodyEnd}>{children}</SheetBodyEnd.Provider>
                </BottomSheetScrollView>
            )}
            {footerTop ? <View style={styles.footerTop}>{footerTop}</View> : null}
            {footer ? <View style={[styles.footer, short && styles.footerShort]}>{footer}</View> : null}
        </BottomSheet>
    );
}

/** A footer pill: `fill` is the ink button, `ghost` the outlined one (the chat cards' buttons). `icon="back"`
 *  leads with a back chevron. `tall` is setup's 52pt pill. */
export function SheetButton({
    label,
    onPress,
    kind,
    icon,
    tall,
    testID,
}: {
    label: string;
    onPress: () => void;
    kind: 'fill' | 'ghost';
    icon?: 'back';
    tall?: boolean;
    testID: string;
}) {
    const styles = useStyles();
    const colors = useColors();
    const fill = kind === 'fill';
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            style={[styles.button, styles.buttonFlex, fill ? styles.buttonPrimary : styles.buttonSecondary, icon && styles.withIcon, tall && styles.tall]}
            testID={testID}
        >
            {icon ? (
                <MaterialIcons
                    {...DECORATIVE_ICON_A11Y}
                    name={I18nManager.isRTL ? 'chevron-right' : 'chevron-left'}
                    size={22}
                    color={fill ? colors.onAccent : colors.ink}
                />
            ) : null}
            <Text maxFontSizeMultiplier={tall ? SHEET_MAX_SCALE : undefined} style={[styles.buttonLabel, fill ? styles.primaryLabel : styles.secondaryLabel, tall && styles.tallLabel]}>
                {label}
            </Text>
        </Pressable>
    );
}

const useStyles = themedStyles((c) =>
    StyleSheet.create({
        ...chatCardStyles(c),
        body: { flex: 1 },
        bodyContent: { flexGrow: 1, paddingHorizontal: SIDE },
        footer: { flexDirection: 'row', gap: 10, paddingTop: 10, paddingHorizontal: SIDE },
        footerTop: { paddingTop: 12, paddingHorizontal: SIDE },
        footerShort: { paddingTop: 16, paddingHorizontal: 0 },
        tall: { minHeight: 52 },
        tallLabel: { fontSize: 17, lineHeight: 24 },
        withIcon: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2 },
    }),
);
