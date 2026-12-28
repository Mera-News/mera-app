// The card a followed story and a fact share: a surface box, its body, and a remove ⊘ at the end.

import PressableCard from '@/components/custom/cards/PressableCard';
import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { GlowHere } from '@/components/custom/setup/SetupGlow';
import { useSetupSpot } from '@/components/custom/setup/SetupSpot';
import { useSetupStep } from '@/lib/setup/setup-store';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

interface CardFrameProps {
    /** What screen readers hear for the whole card. */
    readonly label: string;
    /** Without it the card is not a button. */
    readonly onPress?: () => void;
    readonly onLongPress?: () => void;
    readonly onRemove: () => void;
    readonly removeLabel: string;
    /** The name screen readers give the remove action on a card that is a button. */
    readonly removeActionName: string;
    readonly removeTestID: string;
    readonly testID?: string;
    /** The spoken body of a card that is not a button, for moving a screen reader to it. */
    readonly bodyRef?: React.ComponentProps<typeof View>['ref'];
    /** A button inside the body, offered to screen readers as an action too. */
    readonly extraAction?: { readonly name: string; readonly label: string; readonly onPress: () => void };
    /** Setup's question this card answers: its cover leaves the card open. */
    readonly question: 'follow' | 'facts';
    /** Drawn on the card's border, over everything, taking no layout (the fact card's work bar). */
    readonly edge?: React.ReactNode;
    readonly children: React.ReactNode;
}

const CardFrame: React.FC<CardFrameProps> = ({
    label,
    onPress,
    onLongPress,
    onRemove,
    removeLabel,
    removeActionName,
    removeTestID,
    testID,
    bodyRef,
    extraAction,
    question,
    edge,
    children,
}) => {
    const dir = useOnboardingDirection();
    const c = useColors();
    const open = useSetupStep() === question;
    const spot = useSetupSpot({ name: removeTestID, level: open ? null : false, r: RADIUS });
    const card = (
        <View
            {...spot}
            collapsable={false}
            style={[
                styles.card,
                { flexDirection: dir.row, backgroundColor: c.surface, borderColor: c.line },
                dir.flip && styles.flipped,
            ]}
        >
            {onPress ? (
                children
            ) : (
                <View
                    ref={bodyRef}
                    accessible={!extraAction}
                    accessibilityLabel={label}
                    testID={testID}
                    // A row, as in the button card: the body's `flex: 1` is then its width. In a column it
                    // is a height of nothing, and the body hangs out of the card.
                    style={{ flex: 1, minWidth: 0, flexDirection: dir.row }}
                >
                    {children}
                </View>
            )}
            {/* Inside a button row the whole row is one accessibility element, so screen readers use
                its remove action instead. */}
            <Pressable
                onPress={onRemove}
                accessible={!onPress}
                importantForAccessibility={onPress ? 'no' : 'yes'}
                accessibilityRole="button"
                accessibilityLabel={removeLabel}
                style={styles.remove}
                testID={removeTestID}
            >
                {open ? <GlowHere level="quiet" r={11} style={styles.removeGlow} name="minus" /> : null}
                <MaterialIcons name="remove-circle-outline" size={20} color={c.ink3} />
            </Pressable>
            {edge}
        </View>
    );

    if (!onPress) return card;
    return (
        <PressableCard
            onPress={onPress}
            onLongPress={onLongPress}
            // The row is ONE accessibility element; removing reaches screen readers as its action.
            accessibilityActions={[
                { name: 'remove', label: removeActionName },
                ...(extraAction ? [{ name: extraAction.name, label: extraAction.label }] : []),
            ]}
            onAccessibilityAction={(e) => {
                if (e.nativeEvent.actionName === 'remove') onRemove();
                else if (e.nativeEvent.actionName === extraAction?.name) extraAction.onPress();
            }}
            accessibilityRole="button"
            accessibilityLabel={label}
            testID={testID}
        >
            {card}
        </PressableCard>
    );
};

const RADIUS = 14;
const styles = StyleSheet.create({
    card: {
        alignItems: 'center',
        gap: 8,
        marginBottom: 12,
        borderRadius: RADIUS,
        borderWidth: StyleSheet.hairlineWidth,
        paddingLeft: 16,
        paddingRight: 6,
        paddingVertical: 12,
    },
    flipped: { paddingLeft: 6, paddingRight: 16 },
    // A 44pt frame given back by negative margins, never hitSlop.
    // Round the 20 pt sign.
    removeGlow: { top: 11, bottom: 11, left: 11, right: 11 },
    remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});

export default CardFrame;
