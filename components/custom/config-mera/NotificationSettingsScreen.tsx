import { Appear } from '@/components/ui/appear';
import { Box } from '@/components/ui/box';
import { GluestackUIProvider } from '@/components/ui/gluestack-ui-provider';
import { HStack } from '@/components/ui/hstack';
import { Pressable } from '@/components/ui/pressable';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Text } from '@/components/ui/text';
import { useToast } from '@/components/ui/toast';
import { VStack } from '@/components/ui/vstack';
import React, { useEffect, useRef, useState } from 'react';
import { ScrollView } from '@/components/ui/scroll-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import HourPicker from '@/components/custom/notifications/HourPicker';
import { useNotificationSettings } from './useNotificationSettings';
import DrillDownHeader, { SUBPAGE_TOP_GAP } from '@/components/custom/config-panel/DrillDownHeader';
import { useColors } from '@/lib/theme/tokens';
import * as Notifications from 'expo-notifications';
import { View } from 'react-native';
import { savePendingNotificationHours } from '@/components/custom/onboarding/pending-notification-hours';
import { useReportSetupBand } from '@/components/custom/setup/use-setup-band';
import { advanceSetup, useSetupStep } from '@/lib/setup/setup-store';
import { useListEndClearance } from '@/lib/navigation/tab-bar';


interface NotificationSettingsScreenProps {
    onBack?: () => void;
}

/**
 * Settings > Notifications. Two controls: the push switch, and when Mera may
 * notify (`HourPicker`, owner). The hours save on their own through
 * `useNotificationSettings`.
 *
 * Setup's reminder question is this same screen: the wheel stands even with the
 * switch off, nothing is written until Save, and Save keeps the hour, asks the
 * phone and goes on whatever it answers.
 */
const NotificationSettingsScreen: React.FC<NotificationSettingsScreenProps> = ({ onBack }) => {
    const { t } = useTranslation();
    const colors = useColors();
    const toast = useToast();
    const insets = useSafeAreaInsets();
    const endClearance = useListEndClearance();
    const inSetup = useSetupStep() === 'notifications';
    // Setup dims all but the wheel and Save: what is dimmed takes no tap, so a screen reader skips it too.
    const dimmed = { accessibilityElementsHidden: inSetup, importantForAccessibility: inSetup ? ('no-hide-descendants' as const) : ('auto' as const) };
    const {
        isLoading,
        saveState,
        isEnabling,
        isDisabling,
        notificationsEnabled,
        osRefused,
        selectedHours,
        handleEnableNotifications,
        openDeviceSettings,
        handleDisableNotifications,
        handleHoursChange,
    } = useNotificationSettings({ inSetup, toast });

    // Setup's hours, held until Save.
    const [picked, setPicked] = useState<number[] | null>(null);
    const latest = useRef<number[] | null>(null);
    const hours = !inSetup ? selectedHours : (picked ?? (notificationsEnabled ? selectedHours : []));
    const band = useReportSetupBand(inSetup);
    const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
    const saving = useRef(false);
    useEffect(() => {
        if (!inSetup) saving.current = false;
    }, [inSetup]);

    const changeSetupHours = (next: number[]) => {
        latest.current = next;
        setPicked(next);
    };

    const saveInSetup = async () => {
        if (saving.current) return;
        saving.current = true;
        // The wheel's hour may already be there, and then there was no change to remember. 8 is the wheel's own start.
        const chosen = latest.current ?? (hours.length > 0 ? hours : [8]);
        await savePendingNotificationHours(chosen);
        handleHoursChange(chosen);
        if (!notificationsEnabled) {
            // Only the phone's own question holds the reader; a phone already asked answers at once.
            const status = await Notifications.requestPermissionsAsync().then((r) => r.status, () => null);
            if (status === 'granted') void handleEnableNotifications();
        }
        advanceSetup();
    };

    const saveStatusLine = () => {
        // Nothing picked: the server takes no empty list, so say what to do.
        if (hours.length === 0) {
            return (
                <Text
                    testID="notifications-zero-times"
                    size="sm"
                    className="text-center"
                    style={{ color: colors.warning }}
                    accessibilityLiveRegion="polite"
                >
                    {t('you.notifications.zeroTimes')}
                </Text>
            );
        }
        if (saveState !== 'saving' && saveState !== 'saved') return null;
        return (
            <Text
                testID="notifications-save-status"
                size="sm"
                className="text-center"
                style={{ color: colors.ink3 }}
                accessibilityLiveRegion="polite"
            >
                {saveState === 'saving' ? t('common.saving') : t('notifications.savedInline')}
            </Text>
        );
    };

    const pushRow = () => (
        <VStack className="mx-4 mb-5" space="md" {...dimmed}>
            <HStack
                className="items-center justify-between px-4 py-3"
                style={{
                    borderRadius: 14,
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.line,
                    minHeight: 52,
                }}
            >
                <Text className="text-base flex-1 mr-3" style={{ color: colors.ink }}>{t('you.notifications.push')}</Text>
                {(isEnabling || isDisabling) ? (
                    <Spinner size="small" />
                ) : (
                    <Switch
                        testID="notifications-push-switch"
                        accessibilityLabel={t('you.notifications.push')}
                        value={notificationsEnabled}
                        onToggle={() => {
                            if (notificationsEnabled) {
                                handleDisableNotifications();
                            } else {
                                handleEnableNotifications();
                            }
                        }}
                        size="md"
                    />
                )}
            </HStack>
            {!notificationsEnabled && !osRefused ? (
                <Text size="sm" style={{ color: colors.ink3 }} testID="notifications-off-line">
                    {t('you.notifications.offLine')}
                </Text>
            ) : null}
            {/* Only when the PHONE refused: phone settings is the one way back. */}
            {!notificationsEnabled && osRefused ? (
                <VStack space="sm" testID="notifications-os-refused">
                    <Text size="sm" style={{ color: colors.ink3 }}>
                        {t('notifications.permissionDenied')}
                    </Text>
                    <Pressable
                        testID="notifications-open-device-settings"
                        onPress={openDeviceSettings}
                        accessibilityRole="button"
                        accessibilityLabel={t('notifications.openDeviceSettings')}
                        className="self-start flex-row items-center rounded-full px-4"
                        style={{ minHeight: 44, borderWidth: 1, borderColor: colors.trackBorder }}
                    >
                        <Text size="sm" style={{ color: colors.ink }}>{t('notifications.openDeviceSettings')}</Text>
                    </Pressable>
                </VStack>
            ) : null}
        </VStack>
    );

    const body = () => (
        <ScrollView
            ref={scroll}
            // In setup the page rests at its end, so Save stands above the card.
            onContentSizeChange={inSetup ? () => scroll.current?.scrollToEnd({ animated: false }) : undefined}
            onScroll={inSetup ? band.onLayout : undefined}
            scrollEventThrottle={16}
            testID="notifications-scroll"
            scrollsToTop={!inSetup}
            className="flex-1"
            contentContainerStyle={{ paddingTop: SUBPAGE_TOP_GAP, paddingBottom: endClearance }}
            showsVerticalScrollIndicator={false}
        >
            {pushRow()}
            {notificationsEnabled || inSetup ? (
                <VStack className="mx-4" space="md">
                    <Text className="font-semibold" size="md" style={{ color: colors.ink }} accessibilityRole="header">
                        {t('you.notifications.when')}
                    </Text>
                    {/* The setup card's bright thing, with room under Save. */}
                    <View
                        testID="setup-reminder-band"
                        ref={band.ref}
                        onLayout={band.onLayout}
                        collapsable={false}
                        style={inSetup ? { paddingBottom: 12 } : undefined}
                    >
                        <HourPicker
                            hours={hours}
                            onChange={inSetup ? changeSetupHours : handleHoursChange}
                            onSave={inSetup ? () => void saveInSetup() : undefined}
                        />
                    </View>
                    <Box style={{ minHeight: inSetup ? 5 : 24 }}>{inSetup ? null : saveStatusLine()}</Box>
                </VStack>
            ) : null}
        </ScrollView>
    );

    return (
        <GluestackUIProvider>
            <Box className="flex-1" style={{ backgroundColor: colors.base }}>

                <Box style={{ paddingTop: insets.top }} {...dimmed}>
                    <DrillDownHeader title={t('notifications.title')} onBack={onBack} />
                </Box>

                {/* Setup's wheel does not wait for the server: offline it would wait for nothing. */}
                {isLoading && !inSetup ? (
                    <VStack className="flex-1 justify-center items-center">
                        <Spinner size="large" />
                    </VStack>
                ) : (
                    <Appear style={{ flex: 1, minHeight: 0 }}>{body()}</Appear>
                )}
            </Box>
        </GluestackUIProvider>
    );
};

export default NotificationSettingsScreen;
