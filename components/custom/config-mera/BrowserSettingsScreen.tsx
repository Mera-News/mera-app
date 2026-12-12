import DrillDownHeader from '@/components/custom/config-panel/DrillDownHeader';
import { ForwardChevron, Group, GroupLabel, Help, Row } from '@/components/custom/you/rows';
import { ScrollView } from '@/components/ui/scroll-view';
import { Pressable } from '@/components/ui/pressable';
import { Switch } from '@/components/ui/switch';
import { Text } from '@/components/ui/text';
import { deleteAllSiteData } from '@/lib/browser/browser-state';
import type { CookieMode, ProtectionName } from '@/lib/browser/site-keep';
import { showDialog } from '@/lib/dialog';
import logger from '@/lib/logger';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { useBrowserSettingsStore } from '@/lib/stores/browser-settings-store';
import { toastManager } from '@/lib/toast-manager';
import { useColors } from '@/lib/theme/tokens';
import { mlkitAvailable, usesMlKit } from '@/lib/translation/language-models';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { MaterialIcons } from '@expo/vector-icons';
import { capabilities } from 'mera-news-browser';
import { router, type Href } from 'expo-router';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const MODE_KEYS = {
  off: 'browser.cookies.off',
  reject: 'browser.cookies.reject',
  accept: 'browser.cookies.accept',
} as const satisfies Record<CookieMode, string>;

const PROTECTION_ROWS = [
  { name: 'permissions', key: 'browser.settings.protectPermissions' },
  { name: 'motionSensors', key: 'browser.settings.protectMotion', iosOnly: true },
  { name: 'askBeforeOpen', key: 'browser.settings.protectAsk' },
  { name: 'dialogLimit', key: 'browser.settings.protectDialogs' },
  { name: 'httpsUpgrade', key: 'browser.settings.protectHttps', iosOnly: true },
] as const satisfies readonly { name: ProtectionName; key: string; iosOnly?: boolean }[];

/** Settings > Browser: the cookie banner default, what Mera keeps, and Delete all site data. */
const BrowserSettingsScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const endClearance = useListEndClearance();
  const cookieMode = useBrowserSettingsStore((s) => s.cookieMode);
  const setCookieMode = useBrowserSettingsStore((s) => s.setCookieMode);
  const gpc = useBrowserSettingsStore((s) => s.gpc);
  const setGpc = useBrowserSettingsStore((s) => s.setGpc);
  const protections = useBrowserSettingsStore((s) => s.protections);
  const setProtection = useBrowserSettingsStore((s) => s.setProtection);
  // zh-TW on iOS stays on Apple's Translation, which manages its own languages; a build without ML Kit has none to list.
  const appLanguage = useAppLanguageStore((s) => s.appLanguage);
  const translationMode = useBrowserSettingsStore((s) => s.translationMode);
  const setTranslationMode = useBrowserSettingsStore((s) => s.setTranslationMode);
  // "On this phone" processing keeps pages on the phone: the row says so and leads to where it is set.
  const onDevice = useMeraProtocolStore((s) => s.processingMode === ProcessingMode.OnDevice);
  const cloud = translationMode === 'cloud' && !onDevice;
  const pageLanguages = !cloud && usesMlKit(appLanguage) && mlkitAvailable();
  const cloudTitle = t('browser.settings.cloudTranslate');

  const onDeleteAll = async () => {
    const ok = await showDialog({
      title: t('browser.settings.deleteAll'),
      body: t('browser.settings.deleteAllConfirm'),
      confirmLabel: t('browser.settings.delete'),
      cancelLabel: t('browser.settings.cancel'),
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteAllSiteData();
      toastManager.showInfo(t('browser.settings.deleteAllDone'));
    } catch (err) {
      logger.captureException(err, { tags: { screen: 'browser-settings' } });
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.base }}>
      <View style={{ flex: 1, paddingTop: insets.top }}>
        <DrillDownHeader title={t('browser.settings.title')} onBack={onBack} backTestID="browser-settings-back" />
        <ScrollView
          className="flex-1"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: endClearance }}
        >
          <Group>
            {onDevice ? (
              <Pressable
                testID="browser-cloud-translate-row"
                onPress={() => router.push('/logged-in/app_container/you/mera-protocol' as Href)}
                accessibilityRole="button"
                accessibilityLabel={t('browser.settings.cloudTranslateOnPhoneA11y')}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 16, paddingVertical: 12 }}
              >
                <Text style={{ flex: 1, color: colors.ink, fontSize: 16, lineHeight: 21 }}>{cloudTitle}</Text>
                <Text style={{ color: colors.ink3, fontSize: 15, lineHeight: 21 }}>{t('you.settings.onThisPhone')}</Text>
                <ForwardChevron />
              </Pressable>
            ) : (
              <Row
                testID="browser-cloud-translate-row"
                title={cloudTitle}
                titleLines={0}
                trailing={
                  <Switch
                    testID="browser-cloud-translate"
                    value={translationMode === 'cloud'}
                    onToggle={(on: boolean) => setTranslationMode(on ? 'cloud' : 'device')}
                    size="md"
                    accessibilityLabel={cloudTitle}
                  />
                }
              />
            )}
            {pageLanguages ? (
              <Row
                testID="browser-page-languages"
                title={t('browser.languages.row')}
                onPress={() => router.push('/logged-in/app_container/you/page-languages' as Href)}
              />
            ) : null}
          </Group>
          <GroupLabel>{t('browser.cookies.title')}</GroupLabel>
          <Group>
            {(Object.keys(MODE_KEYS) as CookieMode[]).map((mode) => (
              <Pressable
                key={mode}
                testID={`browser-cookie-${mode}`}
                onPress={() => setCookieMode(mode)}
                accessibilityRole="radio"
                accessibilityState={{ selected: cookieMode === mode, checked: cookieMode === mode }}
                style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 16 }}
              >
                <Text style={{ flex: 1, color: colors.ink, fontSize: 16 }}>{t(MODE_KEYS[mode])}</Text>
                {cookieMode === mode ? <MaterialIcons name="check" size={20} color={colors.accent} /> : null}
              </Pressable>
            ))}
          </Group>
          <Group>
            {PROTECTION_ROWS.filter((r) => !('iosOnly' in r) || Platform.OS === 'ios').map((r) => (
              <Row
                key={r.name}
                testID={`browser-protect-${r.name}-row`}
                title={t(r.key)}
                trailing={
                  <Switch
                    testID={`browser-protect-${r.name}`}
                    value={protections[r.name]}
                    onToggle={(on: boolean) => setProtection(r.name, on)}
                    size="md"
                    accessibilityLabel={t(r.key)}
                  />
                }
              />
            ))}
          </Group>
          <Group>
            <Row
              testID="browser-gpc-row"
              title={t('browser.settings.gpc')}
              trailing={<Switch testID="browser-gpc" value={gpc} onToggle={setGpc} size="md" accessibilityLabel={t('browser.settings.gpc')} />}
            />
          </Group>
          <View style={{ marginTop: 12, marginBottom: 12 }}>
            <Help>{t(capabilities().siteContainers ? 'browser.settings.keepNote' : 'browser.menu.shared')}</Help>
          </View>
          <Group>
            <Row
              testID="browser-delete-all"
              title={t('browser.settings.deleteAll')}
              titleColor={colors.negative}
              hideChevron
              onPress={onDeleteAll}
            />
          </Group>
        </ScrollView>
      </View>
    </View>
  );
};

export default BrowserSettingsScreen;
