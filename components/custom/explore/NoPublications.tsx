// The Publications side before it has a tab: the empty frame and its words. The add button is in the header.
import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import EmptyMark from '@/components/custom/explore/EmptyMark';
import { Text } from '@/components/ui/text';
import { useTabBarClearance } from '@/lib/navigation/tab-bar';
import { useSetupCardRoom } from '@/lib/setup/setup-store';
import { useColors } from '@/lib/theme/tokens';

interface Props {
    readonly active: boolean;
    readonly headerHeight: number;
    readonly bottomClearance: number;
    readonly onActive: () => void;
    /** The add field is open: its list is all there is to see. */
    readonly bare: boolean;
}

export default function NoPublications({ active, headerHeight, bottomClearance, onActive, bare }: Props) {
    const { t } = useTranslation();
    const colors = useColors();
    // In setup the card lies over the page's lower part.
    const cardRoom = useSetupCardRoom();
    const bar = useTabBarClearance();
    useEffect(() => {
        if (active) onActive();
    }, [active, onActive]);
    return (
        <View style={[styles.page, { paddingTop: headerHeight, paddingBottom: cardRoom ? bar + cardRoom : bottomClearance }]} testID="explore-no-publications">
            {bare ? null : (
                <>
                    <EmptyMark active={active} />
                    <Text style={[styles.words, { color: colors.ink }]}>{t('explore.noPublications')}</Text>
                </>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    page: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
    words: { fontSize: 20, lineHeight: 28, fontWeight: '700', textAlign: 'center', marginTop: 34 },
});
