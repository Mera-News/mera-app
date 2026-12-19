import { Group, GroupLabel, Row, Badge } from '@/components/custom/you/rows';
import { Pressable } from '@/components/ui/pressable';
import { MaterialIcons } from '@expo/vector-icons';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Text } from '@/components/ui/text';
import { CONTENT_POLICY_URL, GITHUB_URL, PRIVACY_URL, RATE_APP_URLS, TERMS_URL, WEBSITE_URL } from '@/lib/config/branding';
import { showFeedback } from '@/lib/feedback';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { useChatInCloud } from '@/lib/stores/mera-protocol-store';
import { useColors } from '@/lib/theme/tokens';
import { getNativeLanguageName } from '@/lib/translation-service';
import { getAppVersion, getGitCommit } from '@/lib/version';
import { openInAppBrowser, withAppLanguage } from '@/lib/web-browser-utils';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Platform, Share, View } from 'react-native';
import { TEXT_SIZE_LABEL_KEYS } from './DisplaySettingsScreen';
import SettingsUsageCard from './SettingsUsageCard';
import SupportIdCopy, { useSupportId } from './SupportIdCopy';
import { useAppPreferences } from './useAppPreferences';
import { PAGE_META, PAGE_SIDE_INSET, type PageExplainer, type PageMeta } from '@/components/custom/nav/page-registry';
import PageExplainerSheet from '@/components/custom/nav/PageExplainerSheet';
import { useExportHistory } from './use-export-history';

/** Settings > How Mera works lists every page explainer, in registry order: the only door to them. */
const EXPLAINER_PAGES = (Object.entries(PAGE_META) as [string, PageMeta][]).filter(
    (entry): entry is [string, PageMeta & { explainer: PageExplainer }] => entry[1].explainer != null,
);

/** Settings sub-screens pushed inside the You stack, so the tab bar stays. */
type YouSettingsScreen = 'display' | 'browser' | 'feed-algorithm' | 'notifications' | 'mera-protocol' | 'app-lock' | 'data';
const youScreen = (screen: YouSettingsScreen) => `/logged-in/app_container/you/${screen}` as Href;

/** The account row: how this account signs in, with the Support ID and its
 *  copy button as the sub-line (the only place Settings shows it). A Row's
 *  subtitle is text only, so this mirrors Row's look. The sub-line keeps its
 *  height while the cached id loads, so the row never jumps. */
const AccountRow: React.FC<{ testID: string; icon: keyof typeof MaterialIcons.glyphMap; title: string }> = ({
    testID,
    icon,
    title,
}) => {
    const colors = useColors();
    const supportId = useSupportId();
    return (
        <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 10, paddingHorizontal: 16 }}>
            <MaterialIcons name={icon} size={20} color={colors.ink2} />
            <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: colors.ink, fontSize: 16, lineHeight: 21 }}>{title}</Text>
                <View style={{ minHeight: 20, marginTop: 2 }}>
                    {supportId ? <SupportIdCopy testID="settings-support-id" compact /> : null}
                </View>
            </View>
        </View>
    );
};


/**
 * You > Settings (FinalSettings #1-#3): the plan card, then General, Privacy
 * and security, Help, Account, Developer (only in developer mode), and a
 * footer of four text links and the version line. Every value is read from
 * the setting it names; a few re-read on focus (the tab stays mounted).
 */
const AppPreferencesTab: React.FC = () => {
    const routerHook = useRouter();
    const { t } = useTranslation();
    const colors = useColors();
    const {
        supportBusy,
        openSupport,
        appLanguage,
        processingMode,
        lockEnabled,
        confirmDeleteAccount,
        confirmLogout,
        devMode,
        setDeveloperMode,
        onVersionTap,
        refreshOnFocus,
        backupOn,
        textStep,
        faqOpening,
        openFaq,
    } = useAppPreferences();
    const chatInCloud = useChatInCloud();
    useFocusEffect(refreshOnFocus);
    const [openExplainer, setOpenExplainer] = useState<PageExplainer | null>(null);
    const { exporting, exportHistory } = useExportHistory('AppPreferencesTab');

    const busy = <Spinner size="small" />;
    const version = getAppVersion();
    const versionText = t('you.settings.version', {
        version: devMode ? `${version} (${getGitCommit()})` : version,
    });

    const link = (label: string, url: string, testID: string) => (
        <Pressable
            key={testID}
            testID={testID}
            onPress={() => void openInAppBrowser(url)}
            accessibilityRole="link"
            accessibilityLabel={label}
            style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 }}
        >
            <Text style={{ color: colors.ink2, fontSize: 13 }}>{label}</Text>
        </Pressable>
    );

    return (
        // No flex-1 and no fill: mounted inside SettingsPage's ScrollView
        // (you/YouPages.tsx), whose bottom padding clears the tab bar.
        <View style={{ paddingHorizontal: PAGE_SIDE_INSET }}>
            {/* First content at the page baseline (header + PAGE_CONTENT_GAP),
                like every tab page: no extra top margin. */}
            <SettingsUsageCard />

            <GroupLabel testID="settings-group-general">{t('you.settings.groupGeneral')}</GroupLabel>
            <Group>
                <Row
                    testID="settings-row-language"
                    leadingIcon="translate"
                    title={t('settings.languageRow')}
                    value={getNativeLanguageName(appLanguage) ?? undefined}
                    onPress={() => routerHook.push('/logged-in/preferences/language' as Href)}
                />
                <Row
                    testID="settings-row-display"
                    leadingIcon="text-fields"
                    title={t('display.screenTitle')}
                    value={t(TEXT_SIZE_LABEL_KEYS[textStep])}
                    onPress={() => routerHook.push(youScreen('display'))}
                />
                <Row
                    testID="settings-row-browser"
                    leadingIcon="language"
                    title={t('browser.settings.title')}
                    subtitle={t('browser.settings.rowSubtitle')}
                    onPress={() => routerHook.push(youScreen('browser'))}
                />
                <Row
                    testID="settings-row-feed-algorithm"
                    leadingIcon="tune"
                    title={t('feedAlgorithm.screenTitle')}
                    onPress={() => routerHook.push(youScreen('feed-algorithm'))}
                />
                <Row
                    testID="settings-row-notifications"
                    leadingIcon="notifications-none"
                    title={t('preferences.notifications')}
                    onPress={() => routerHook.push(youScreen('notifications'))}
                />
            </Group>

            <GroupLabel testID="settings-group-privacy">{t('you.settings.groupPrivacy')}</GroupLabel>
            <Group>
                <Row
                    testID="settings-row-mera-protocol"
                    leadingIcon="verified-user"
                    title={t('preferences.meraProtocol')}
                    beta={processingMode === ProcessingMode.OnDevice}
                    trailing={
                        <Badge
                            tone="positive"
                            label={
                                processingMode !== ProcessingMode.OnDevice
                                    ? t('you.settings.privateCloud')
                                    : chatInCloud
                                      ? t('you.settings.onThisPhoneCloudChat')
                                      : t('you.settings.onThisPhone')
                            }
                        />
                    }
                    onPress={() => routerHook.push(youScreen('mera-protocol'))}
                />
                <Row
                    testID="settings-row-app-lock"
                    leadingIcon="lock-outline"
                    title={t('you.settings.appLock')}
                    value={lockEnabled ? t('you.settings.on') : t('you.settings.off')}
                    onPress={() => routerHook.push(youScreen('app-lock'))}
                />
                <Row
                    testID="settings-row-backup"
                    leadingIcon="folder-open"
                    title={t('you.settings.yourData')}
                    value={backupOn ? t('you.settings.backupOn') : t('you.settings.backupOff')}
                    onPress={() => routerHook.push(youScreen('data'))}
                />
            </Group>

            <GroupLabel testID="settings-group-help">{t('settings.groupHelp')}</GroupLabel>
            <Group>
                <Row
                    testID="settings-row-faq"
                    leadingIcon="help-outline"
                    title={t('preferences.faq')}
                    trailing={faqOpening ? busy : null}
                    onPress={openFaq}
                />
                {/* Never disabled while support opens: re-entry is guarded in useSupportAction. */}
                <Row
                    testID="settings-row-support"
                    leadingIcon="support-agent"
                    title={supportBusy ? t('support.opening') : t('preferences.support')}
                    trailing={supportBusy ? busy : null}
                    onPress={() => { void openSupport(); }}
                />
                {/* Every build; inert in dev (Sentry is off). */}
                <Row
                    testID="settings-row-report-bug"
                    leadingIcon="bug-report"
                    title={t('preferences.reportBug')}
                    onPress={() => showFeedback()}
                />
                <Row
                    testID="settings-row-rate"
                    leadingIcon="rate-review"
                    title={t('preferences.rateApp')}
                    onPress={() => {
                        Linking.openURL(RATE_APP_URLS.native).catch(() =>
                            openInAppBrowser(RATE_APP_URLS.web).catch(() => undefined)
                        );
                    }}
                />
                {/* The plain site link, no referral code. A dismissed sheet or a failure is nothing to report. */}
                <Row
                    testID="settings-row-share"
                    leadingIcon="ios-share"
                    title={t('settings.shareApp')}
                    onPress={() => {
                        Share.share({ message: WEBSITE_URL }).catch(() => undefined);
                    }}
                />
            </Group>

            <GroupLabel testID="settings-group-how">{t('tutorials.entryRow')}</GroupLabel>
            <Group>
                <Row
                    testID="settings-row-tutorials"
                    leadingIcon="school"
                    title={t('feedShortcuts.tutorials')}
                    onPress={() => routerHook.push('/tutorials' as Href)}
                />
                {EXPLAINER_PAGES.map(([id, meta]) => (
                    <Row
                        key={id}
                        testID={`settings-row-explainer-${id}`}
                        title={t(meta.labelKey)}
                        onPress={() => setOpenExplainer(meta.explainer)}
                    />
                ))}
            </Group>

            <GroupLabel testID="settings-group-account">{t('settings.groupAccount')}</GroupLabel>
            <Group>
                <AccountRow testID="settings-row-phone" icon="smartphone" title={t('you.settings.signedInPhone')} />
            </Group>
            {/* Under the account card: who sends receipts. Restore purchases lives on Manage plan. */}
            <View style={{ paddingHorizontal: 4, paddingTop: 8, paddingBottom: 12 }}>
                <Text style={{ color: colors.ink3, fontSize: 13 }}>
                    {t(Platform.OS === 'ios' ? 'subscription.invoicesAppStore' : 'subscription.invoicesPlayStore')}
                </Text>
            </View>
            <Group>
                <Row
                    testID="settings-row-delete-account"
                    leadingIcon="delete-forever"
                    title={t('preferences.deleteAccount')}
                    titleColor={colors.negative}
                    subtitle={t('manageData.deleteAccountHint')}
                    onPress={() => void confirmDeleteAccount()}
                />
                <Row
                    testID="settings-row-logout"
                    leadingIcon="logout"
                    title={t('preferences.logout')}
                    titleColor={colors.negative}
                    onPress={() => { void confirmLogout(); }}
                    hideChevron
                />
            </Group>

            {devMode ? (
                <>
                    <GroupLabel testID="settings-group-developer">{t('you.settings.developer')}</GroupLabel>
                    <Group>
                        <Row
                            testID="settings-row-developer-mode"
                            leadingIcon="code"
                            title={t('you.settings.developerMode')}
                            subtitle={t('you.settings.developerHint')}
                            trailing={<Switch value={devMode} onToggle={(on: boolean) => void setDeveloperMode(on)} size="md" />}
                        />
                        <Row
                            testID="settings-row-export-history"
                            leadingIcon="ios-share"
                            title={t('manageData.exportHistoryTitle')}
                            subtitle={t('manageData.exportHint')}
                            trailing={exporting ? busy : null}
                            onPress={() => void exportHistory()}
                        />
                    </Group>
                </>
            ) : null}

            <View style={{ alignItems: 'center', paddingVertical: 16 }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' }}>
                    {link(t('preferences.privacyPolicy'), withAppLanguage(PRIVACY_URL), 'settings-link-privacy')}
                    {link(t('preferences.termsOfService'), withAppLanguage(TERMS_URL), 'settings-link-terms')}
                    {link(t('preferences.contentPolicy'), withAppLanguage(CONTENT_POLICY_URL), 'settings-link-content')}
                    {link(t('auth.sourceCode'), GITHUB_URL, 'settings-link-source-code')}
                </View>
                {/* Three taps here within 1.5 s toggle developer mode. */}
                <Pressable testID="settings-version" onPress={onVersionTap} accessible={false} style={{ minHeight: 44, justifyContent: 'center' }}>
                    <Text style={{ color: colors.ink3, fontSize: 12 }}>{versionText}</Text>
                </Pressable>
            </View>
            <PageExplainerSheet explainer={openExplainer} open={openExplainer != null} onClose={() => setOpenExplainer(null)} />
        </View>
    );
};

export default AppPreferencesTab;