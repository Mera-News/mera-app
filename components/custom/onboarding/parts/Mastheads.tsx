// The "I read" list: one outlet per hairline row, its name set large like a newspaper masthead and a
// star at the end. A tap anywhere on the row picks or unpicks it, through the same writer as search.
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import type { usePublicationRowPrefs } from '@/components/custom/publication-preferences/use-publication-row-prefs';
import { useDisplayPublication } from '@/lib/stores/publication-display-store';
import { useColors } from '@/lib/theme/tokens';

import type { Outlet } from '../flow/use-outlets';
import { useOnboardingDirection } from '../flow/direction';

const ROW = 52;
const NAME = 20;

type PublisherRow = ReturnType<ReturnType<typeof usePublicationRowPrefs>['publisherRow']>;

function Masthead({ outlet, row }: { outlet: Outlet; row: PublisherRow }) {
    const { t } = useTranslation();
    const c = useColors();
    const dir = useOnboardingDirection();
    const name = useDisplayPublication(outlet.name.trim()) || outlet.name;
    const picked = row.starred;
    return (
        <Pressable
            testID={`onboarding-masthead-${outlet.id}`}
            onPress={row.onStar}
            disabled={row.busy}
            accessibilityRole="button"
            accessibilityLabel={t(picked ? 'onboarding.v2.sources.unpickA11y' : 'onboarding.v2.sources.pickA11y', { name })}
            accessibilityState={{ selected: picked, disabled: row.busy }}
            style={[styles.row, { borderBottomColor: c.line, flexDirection: dir.row }]}
        >
            <Text style={[styles.name, { color: c.ink }, dir.text]} numberOfLines={1}>
                {name}
            </Text>
            <View {...DECORATIVE_ICON_A11Y} testID={`onboarding-masthead-${outlet.id}-star`}>
                <MaterialIcons name={picked ? 'star' : 'star-border'} size={26} color={picked ? c.accentMark : c.ink3} />
            </View>
        </Pressable>
    );
}

export default function Mastheads({ outlets, rowFor }: { outlets: readonly Outlet[]; rowFor: (o: Outlet) => PublisherRow }) {
    return (
        <View testID="onboarding-mastheads">
            {outlets.map((o) => (
                <Masthead key={o.id} outlet={o} row={rowFor(o)} />
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    row: { minHeight: ROW, alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
    // 1.4 times the size: no script's marks are clipped.
    name: { flex: 1, fontSize: NAME, lineHeight: 28, fontWeight: '600' },
});
