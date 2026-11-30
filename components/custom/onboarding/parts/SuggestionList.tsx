// A multi-select list: each row a checkbox (role, checked state, check circle), one tap toggles it.
// Rows stay mounted while a new search runs, so a tap under a finger is never dropped.
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';

export interface SuggestionItem {
    key: string;
    label: string;
    checked: boolean;
    /** The typed row (no mark); the model's rows carry Mera's. */
    own?: boolean;
}

interface SuggestionListProps {
    items: readonly SuggestionItem[];
    onToggle: (item: SuggestionItem) => void;
    disabled?: boolean;
    testID?: string;
}

export default function SuggestionList({ items, onToggle, disabled = false, testID = 'onboarding-suggestions' }: SuggestionListProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    return (
        <View testID={testID}>
            {items.map((item) => (
                <Pressable
                    key={item.key}
                    onPress={() => onToggle(item)}
                    disabled={disabled}
                    accessibilityRole="checkbox"
                    // Mera's rows carry no mark (one mark on screen, owner); screen readers hear it.
                    accessibilityLabel={item.own ? item.label : `${item.label}, ${t('onboarding.v2.facts.suggestedByMera')}`}
                    accessibilityState={{ checked: item.checked, disabled }}
                    style={[styles.row, { flexDirection: dir.row, borderBottomColor: colors.line }]}
                    testID={`${testID}-${item.key}`}
                >
                    <View
                        {...DECORATIVE_ICON_A11Y}
                        style={[styles.circle, { borderColor: item.checked ? colors.ink : colors.ink3, backgroundColor: item.checked ? colors.ink : 'transparent' }]}
                    >
                        {item.checked ? <MaterialIcons name="check" size={16} color={colors.base} /> : null}
                    </View>
                    <Text style={[styles.label, { color: colors.ink }, dir.text]}>{item.label}</Text>
                </Pressable>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    row: { minHeight: 52, alignItems: 'center', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
    circle: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
    label: { flex: 1, fontSize: 17, lineHeight: 22, fontWeight: '500' },
});
