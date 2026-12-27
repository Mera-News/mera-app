// A town's or region's list with nothing in it: a normal answer, not an error.
import React from 'react';
import { useTranslation } from 'react-i18next';

import EmptyMark from '@/components/custom/explore/EmptyMark';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';

export default function PlaceEmpty({ active }: { readonly active: boolean }) {
    const { t } = useTranslation();
    return (
        <VStack className="items-center py-16 p-6" space="md" testID="explore-place-empty">
            <EmptyMark active={active} />
            <Text size="md" className="text-ink-2 text-center">
                {t('explore.placeEmpty')}
            </Text>
        </VStack>
    );
}
