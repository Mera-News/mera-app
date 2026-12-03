import { Text } from '@/components/ui/text';
import { deleteAllSiteData, loadCookieDefault, saveCookieDefault } from '@/lib/browser/browser-state';
import type { CookieMode } from '@/lib/browser/site-keep';
import { toastManager } from '@/lib/toast-manager';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, View } from 'react-native';

const MODES: CookieMode[] = ['off', 'reject', 'accept'];

/** Settings > Browser: the default cookie banner level, what is kept, and a wipe. */
const BrowserSettings: React.FC = () => {
  const { t } = useTranslation();
  const colors = useColors();
  const [mode, setMode] = useState<CookieMode>('reject');
  useEffect(() => {
    void loadCookieDefault().then(setMode);
  }, []);

  const confirmDelete = () =>
    Alert.alert(t('browser.settings.deleteAllConfirm'), undefined, [
      { text: t('browser.settings.cancel'), style: 'cancel' },
      {
        text: t('browser.settings.delete'),
        style: 'destructive',
        onPress: () => void deleteAllSiteData().then(() => toastManager.showSuccess(t('browser.settings.deleteAllDone'), '')),
      },
    ]);

  return (
    <View style={{ gap: 16 }} testID="browser-settings">
      <Text style={{ color: colors.ink, fontSize: 17, lineHeight: 24, fontWeight: '600' }}>{t('browser.cookies.title')}</Text>
      <View accessibilityRole="radiogroup">
        {MODES.map((m) => (
          <Pressable
            key={m}
            testID={`browser-settings-cookie-${m}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: mode === m }}
            onPress={() => {
              setMode(m);
              void saveCookieDefault(m);
            }}
            style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 }}
          >
            <MaterialIcons name={mode === m ? 'radio-button-checked' : 'radio-button-unchecked'} size={22} color={mode === m ? colors.ink : colors.ink3} />
            <Text style={{ color: colors.ink, fontSize: 16, lineHeight: 22 }}>{t(`browser.cookies.${m}`)}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={{ color: colors.ink2, fontSize: 15, lineHeight: 21 }}>{t('browser.settings.keepNote')}</Text>
      <Pressable testID="browser-settings-delete-all" accessibilityRole="button" onPress={confirmDelete} style={{ minHeight: 48, justifyContent: 'center' }}>
        <Text style={{ color: colors.negative, fontSize: 16, lineHeight: 22, fontWeight: '600' }}>{t('browser.settings.deleteAll')}</Text>
      </Pressable>
    </View>
  );
};

export default BrowserSettings;
