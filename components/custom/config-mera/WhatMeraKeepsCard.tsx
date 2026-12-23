import { Appear } from '@/components/ui/appear';
import { Box } from '@/components/ui/box';
import { HStack } from '@/components/ui/hstack';
import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import { PRIVACY_URL } from '@/lib/config/branding';
import { openInAppBrowser, withAppLanguage } from '@/lib/web-browser-utils';
import { MaterialIcons } from '@expo/vector-icons';
import { useColors } from '@/lib/theme/tokens';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';
import SupportIdCopy from './SupportIdCopy';

export type KeepsLineKey =
    | 'manageData.keeps.planAppStore'
    | 'manageData.keeps.planPlayStore'
    | 'manageData.keeps.signInRecordIos'
    | 'manageData.keeps.signInRecordAndroid'
    | 'manageData.keeps.usage'
    | 'manageData.keeps.topics';

/** The lines the card lists, in order, naming only this phone's platform (App Review 2.3.10). */
export function keepsLineKeys(platform: string): KeepsLineKey[] {
    const ios = platform === 'ios';
    return [
        ios ? 'manageData.keeps.planAppStore' : 'manageData.keeps.planPlayStore',
        ios ? 'manageData.keeps.signInRecordIos' : 'manageData.keeps.signInRecordAndroid',
        'manageData.keeps.usage',
        'manageData.keeps.topics',
    ];
}

/**
 * "What Mera keeps about you": one collapsed row on Manage data, below the
 * backup section, expanding to a plain list of what the server keeps for this
 * account, the Support ID, and the privacy policy. Neutral, not red: nothing
 * here deletes anything.
 *
 * Lives in its own file so ManageDataScreen.test.tsx can stub it the way it
 * stubs BackupSection; this component reaches the clipboard and
 * the user store.
 */
const WhatMeraKeepsCard: React.FC = () => {
    const { t } = useTranslation();
    const colors = useColors();
    const [expanded, setExpanded] = useState(false);
    const lines = keepsLineKeys(Platform.OS);

    const title = t('manageData.keeps.title');

    return (
        <Box testID="manage-data-keeps" className="mb-4 rounded-lg border border-line bg-surface">
            <Pressable
                testID="manage-data-keeps-toggle"
                onPress={() => setExpanded((v) => !v)}
                accessible
                accessibilityRole="button"
                accessibilityLabel={title}
                accessibilityState={{ expanded }}
                className="flex-row items-center justify-between py-3 px-4"
                style={{ minHeight: 44 }}
            >
                <HStack space="md" className="items-center flex-1">
                    <MaterialIcons name="privacy-tip" size={22} color={colors.ink2} />
                    <Text className="text-base text-ink flex-1">{title}</Text>
                </HStack>
                <MaterialIcons
                    name={expanded ? 'expand-less' : 'expand-more'}
                    size={22}
                    color={colors.ink3}
                />
            </Pressable>

            {expanded ? (
                <Appear>
                <VStack testID="manage-data-keeps-body" space="sm" className="px-4 pb-4">
                    {lines.map((key) => (
                        <Text
                            key={key}
                            testID={`manage-data-keeps-line-${key.split('.').pop()}`}
                            size="sm"
                            className="text-ink"
                        >
                            {t(key)}
                        </Text>
                    ))}

                    <SupportIdCopy testID="manage-data-keeps-support-id" />

                    <Pressable
                        testID="manage-data-keeps-privacy"
                        onPress={() => openInAppBrowser(withAppLanguage(PRIVACY_URL))}
                        accessible
                        accessibilityRole="link"
                        accessibilityLabel={t('manageData.keeps.privacyLink')}
                        className="justify-center self-start"
                        style={{ minHeight: 44 }}
                    >
                        <Text size="sm" className="text-primary-500 font-semibold">
                            {t('manageData.keeps.privacyLink')}
                        </Text>
                    </Pressable>
                </VStack>
                </Appear>
            ) : null}
        </Box>
    );
};

export default WhatMeraKeepsCard;
