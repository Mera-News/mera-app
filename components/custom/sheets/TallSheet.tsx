// The app's sheet (owner): it opens just under the status bar, its content scrolls in its own area and
// stays above the keyboard, and its buttons sit in a pinned footer. Swipe down from the grab strip or the
// top of the content, the scrim or Back close it. `short` is the one exception (a question with two buttons): it sits at the
// bottom at its natural height. The Add a fact, Follow a story and Explore setup sheets build on it.
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { I18nManager, Pressable, StyleSheet, Text, View } from 'react-native';

import { chatCardStyles } from '@/components/custom/floating-chat/card-style';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { BottomSheet, BottomSheetScrollView } from '@/components/ui/bottom-sheet';
import { themedStyles, useColors } from '@/lib/theme/tokens';

const SIDE = 20;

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
    testID: string;
    children: React.ReactNode;
}

export default function TallSheet({ visible, onClose, onClosed, footer, footerTop, short, testID, children }: TallSheetProps) {
    const styles = useStyles();
    return (
        <BottomSheet open={visible} onClose={onClose} onClosed={onClosed} fullHeight={!short} avoidKeyboard dragHandleOnly testID={testID}>
            {short ? (
                // A short sheet's content already has the kit's 20pt sides.
                <View>{children}</View>
            ) : (
                <BottomSheetScrollView
                    style={styles.body}
                    contentContainerStyle={styles.bodyContent}
                    keyboardShouldPersistTaps="handled"
                    // Scroll ticks (translated lines translate once seen) come from BottomSheetScrollView.
                    testID={`${testID}-body`}
                >
                    {children}
                </BottomSheetScrollView>
            )}
            {footerTop ? <View style={styles.footerTop}>{footerTop}</View> : null}
            {footer ? <View style={[styles.footer, short && styles.footerShort]}>{footer}</View> : null}
        </BottomSheet>
    );
}

/** A footer pill: `fill` is the ink button, `ghost` the outlined one (the chat cards' buttons). `icon="back"`
 *  leads with a back chevron. */
export function SheetButton({
    label,
    onPress,
    kind,
    icon,
    testID,
}: {
    label: string;
    onPress: () => void;
    kind: 'fill' | 'ghost';
    icon?: 'back';
    testID: string;
}) {
    const styles = useStyles();
    const colors = useColors();
    const fill = kind === 'fill';
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            style={[styles.button, styles.buttonFlex, fill ? styles.buttonPrimary : styles.buttonSecondary, icon && styles.withIcon]}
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
            <Text style={[styles.buttonLabel, fill ? styles.primaryLabel : styles.secondaryLabel]}>{label}</Text>
        </Pressable>
    );
}

const useStyles = themedStyles((c) =>
    StyleSheet.create({
        ...chatCardStyles(c),
        body: { flex: 1 },
        bodyContent: { paddingHorizontal: SIDE, paddingBottom: 16 },
        footer: { flexDirection: 'row', gap: 10, paddingTop: 10, paddingHorizontal: SIDE },
        footerTop: { paddingTop: 12, paddingHorizontal: SIDE },
        footerShort: { paddingTop: 16, paddingHorizontal: 0 },
        withIcon: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2 },
    }),
);
