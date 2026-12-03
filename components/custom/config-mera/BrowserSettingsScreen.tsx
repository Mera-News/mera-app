import DrillDownHeader from '@/components/custom/config-panel/DrillDownHeader';
import { Group, GroupLabel, Help, Row } from '@/components/custom/you/rows';
import { ScrollView } from '@/components/ui/scroll-view';
import { setSetting } from '@/lib/database/services/setting-service';
import { BROWSER_KEPT_SITES_KEY, type CookieMode } from '@/lib/browser/site-keep';
import { showDialog } from '@/lib/dialog';
import logger from '@/lib/logger';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { useBrowserSettingsStore } from '@/lib/stores/browser-settings-store';
import { toastManager } from '@/lib/toast-manager';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const MODE_KEYS = {
  off: 'browser.cookies.off',
  reject: 'browser.cookies.reject',
  accept: 'browser.cookies.accept',
} as const satisfies Record<CookieMode, string>;

/** Clears every site's data, and the record of which sites were kept. */
export async function deleteAllSiteData(): Promise<void> {
  // Lazy: the native module must not load with the settings stack.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  await require('mera-news-browser').wipeAll();
  await setSetting(BROWSER_KEPT_SITES_KEY, '{}');
}

/** Settings > Browser: the cookie banner default, what Mera keeps, and Delete all site data. */
const BrowserSettingsScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const endClearance = useListEndClearance();
  const cookieMode = useBrowserSettingsStore((s) => s.cookieMode);
  const setCookieMode = useBrowserSettingsStore((s) => s.setCookieMode);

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
          <GroupLabel>{t('browser.cookies.title')}</GroupLabel>
          <Group>
            {(Object.keys(MODE_KEYS) as CookieMode[]).map((mode) => (
              <Row
                key={mode}
                testID={`browser-cookie-${mode}`}
                title={t(MODE_KEYS[mode])}
                hideChevron
                onPress={() => setCookieMode(mode)}
                trailing={
                  cookieMode === mode ? <MaterialIcons name="check" size={20} color={colors.ink} /> : undefined
                }
              />
            ))}
          </Group>
          <View style={{ marginTop: 12, marginBottom: 12 }}>
            <Help>{t('browser.settings.keepNote')}</Help>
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
