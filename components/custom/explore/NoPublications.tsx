// The Publications side before it has a tab.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { Button, ButtonText } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import { useColors } from '@/lib/theme/tokens';

interface Props {
    readonly active: boolean;
    readonly headerHeight: number;
    readonly bottomClearance: number;
    readonly onActive: () => void;
    readonly onFind: () => void;
}

export default function NoPublications({ active, headerHeight, bottomClearance, onActive, onFind }: Props) {
    const { t } = useTranslation();
    const colors = useColors();
    useEffect(() => {
        if (active) onActive();
    }, [active, onActive]);
    return (
        <VStack space="lg" style={[styles.page, { paddingTop: headerHeight, paddingBottom: bottomClearance }]} testID="explore-no-publications">
            <MaterialIcons name="newspaper" size={48} color={colors.ink3} {...DECORATIVE_ICON_A11Y} />
            <Text size="md" className="text-ink-2 text-center">
                {t('explore.noPublications')}
            </Text>
            <Button onPress={onFind} testID="explore-find-publication">
                <ButtonText>{t('explore.findPublication')}</ButtonText>
            </Button>
        </VStack>
    );
}

const styles = StyleSheet.create({ page: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 } });
