// The five tabs, drawn only: the real bar cannot exist inside setup. An arrow stands over the named one.
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { TAB_ORDER, type TabId } from '@/components/custom/nav/page-registry';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';

// The Material names of app_container/_layout.tsx, which keeps them inline.
const ICONS = {
    feed: 'newspaper',
    stories: 'format-list-bulleted',
    world: 'public',
    library: 'bookmark-border',
    you: 'settings',
} as const;

export default function TabBarPicture({ tab }: { tab: TabId }) {
    const c = useColors();
    const dir = useOnboardingDirection();
    return (
        <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={[styles.arrows, { flexDirection: dir.row }]} testID="setup-tab-arrows">
                {TAB_ORDER.map((id) => (
                    <View key={id} style={styles.cell}>
                        {id === tab ? <MaterialIcons name="arrow-drop-down" size={24} color={c.ink} testID={`setup-tab-arrow-${id}`} /> : null}
                    </View>
                ))}
            </View>
            <View style={[styles.bar, { flexDirection: dir.row, backgroundColor: c.surfaceRaised, borderColor: c.line }]} testID="setup-tab-bar">
                {TAB_ORDER.map((id) => (
                    <View key={id} style={styles.cell} testID={`setup-tab-${id}`}>
                        <View style={[styles.icon, id === tab && { backgroundColor: c.line }]}>
                            <MaterialIcons name={ICONS[id]} size={24} color={id === tab ? c.ink : c.ink3} />
                        </View>
                    </View>
                ))}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    arrows: { height: 24, marginHorizontal: 20 },
    bar: { marginHorizontal: 20, borderRadius: 28, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 6 },
    cell: { flex: 1, alignItems: 'center' },
    icon: { width: 56, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
