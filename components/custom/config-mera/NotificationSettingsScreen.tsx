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
import React from 'react';
import { ScrollView } from '@/components/ui/scroll-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import HourPicker from '@/components/custom/notifications/HourPicker';
import { useNotificationSettings } from './useNotificationSettings';
import DrillDownHeader, { SUBPAGE_TOP_GAP } from '@/components/custom/config-panel/DrillDownHeader';
import { useColors } from '@/lib/theme/tokens';
import { useListEndClearance } from '@/lib/navigation/tab-bar';


interface NotificationSettingsScreenProps {
    onBack?: () => void;
}

/**
 * Settings > Notifications. Two controls: the push switch, and when Mera may
 * notify (the onboarding step's `HourPicker`, owner). The hours save on their
 * own through `useNotificationSettings`.
 */
const NotificationSettingsScreen: React.FC<NotificationSettingsScreenProps> = ({ onBack }) => {
    const { t } = useTranslation();
    const colors = useColors();
    const toast = useToast();
    const insets = useSafeAreaInsets();
    const endClearance = useListEndClearance();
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
    } = useNotificationSettings({ isOnboarding: false, toast });

    const saveStatusLine = () => {
        // Nothing picked: the server takes no empty list, so say what to do.
        if (selectedHours.length === 0) {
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
        <VStack className="mx-4 mb-5" space="md">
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
            testID="notifications-scroll"
            className="flex-1"
            contentContainerStyle={{ paddingTop: SUBPAGE_TOP_GAP, paddingBottom: endClearance }}
            showsVerticalScrollIndicator={false}
        >
            {pushRow()}
            {notificationsEnabled ? (
                <VStack className="mx-4" space="md">
                    <Text className="font-semibold" size="md" style={{ color: colors.ink }} accessibilityRole="header">
                        {t('you.notifications.when')}
                    </Text>
                    <HourPicker hours={selectedHours} onChange={handleHoursChange} />
                    <Box style={{ minHeight: 24 }}>{saveStatusLine()}</Box>
                </VStack>
            ) : null}
        </ScrollView>
    );

    return (
        <GluestackUIProvider>
            <Box className="flex-1" style={{ backgroundColor: colors.base }}>

                <Box style={{ paddingTop: insets.top }}>
                    <DrillDownHeader title={t('notifications.title')} onBack={onBack} />
                </Box>

                {isLoading ? (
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
