// Profile's "+ What should Mera know?": the page's main button, over the facts.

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
}

const AddRow: React.FC<AddRowProps> = ({ label, onPress, testID }) => {
    const c = useColors();
    return (
        <TapPressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={testID}>
            <View style={[styles.row, { backgroundColor: c.accent }]}>
                <MaterialIcons name="add" size={20} color={c.onAccent} />
                <Text style={{ flexShrink: 1, color: c.onAccent, textAlign: 'center', fontSize: 16, lineHeight: 22, fontWeight: '600' }}>{label}</Text>
            </View>
        </TapPressable>
    );
};

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        minHeight: 52,
        paddingVertical: 8,
        paddingHorizontal: 14,
        borderRadius: 26,
    },
});

export default AddRow;
