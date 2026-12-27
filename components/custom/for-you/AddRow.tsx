// A "+ Add a fact" / "+ Follow a story" row: a page's way to open its add sheet
// (Profile over its facts, Stories over its followed stories). One
// look for both, a surface panel like the cards around it.

import TapPressable from '@/components/custom/cards/TapPressable';
import { Text } from '@/components/ui/text';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';

interface AddRowProps {
    readonly label: string;
    readonly onPress: () => void;
    readonly testID: string;
    /** Setup's picture mirrors itself before the layout does (onboarding/flow/direction). */
    readonly direction?: 'row' | 'row-reverse';
}

const AddRow: React.FC<AddRowProps> = ({ label, onPress, testID, direction }) => {
    const c = useColors();
    return (
        <TapPressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={testID}>
            <View style={[styles.row, { backgroundColor: c.surface, borderColor: c.line }, direction && { flexDirection: direction }]}>
                <MaterialIcons name="add" size={20} color={c.ink} />
                <Text style={{ flexShrink: 1, color: c.ink, fontSize: 15, lineHeight: 20, fontWeight: '600' }}>{label}</Text>
            </View>
        </TapPressable>
    );
};

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        minHeight: 48,
        paddingVertical: 8,
        paddingHorizontal: 14,
        borderRadius: 14,
        borderWidth: StyleSheet.hairlineWidth,
    },
});

export default AddRow;
