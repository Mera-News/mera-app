import DrillDownHeader from '@/components/custom/config-panel/DrillDownHeader';
import { formatModelSize } from '@/components/custom/auth/first-launch/model-size';
import { Help } from '@/components/custom/you/rows';
import { Pressable } from '@/components/ui/pressable';
import { ScrollView } from '@/components/ui/scroll-view';
import { Text } from '@/components/ui/text';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';
import { SUPPORTED_LANGUAGES, getNativeLanguageName } from '@/lib/translation-service';
import {
  allModelCodes,
  deleteModel,
  getAllModels,
  getModel,
  missingDownloadBytes,
  refreshModels,
  requiredModels,
  useLanguageModels,
  type ModelState,
} from '@/lib/translation/language-models';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** The language's name in its own script: the app's own endonym, else the platform's. */
function endonym(code: string): string {
  const own = SUPPORTED_LANGUAGES.find((l) => l.code === code || l.code.split('-')[0] === code);
  if (own) return own.native;
  try {
    return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? getNativeLanguageName(code) ?? code;
  } catch {
    return getNativeLanguageName(code) ?? code;
  }
}

/** Settings > Browser > Page languages: the ML Kit models on this phone, one row each. */
const PageLanguagesScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { t } = useTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const endClearance = useListEndClearance();
  const appLanguage = useAppLanguageStore((s) => s.appLanguage);
  const states = useLanguageModels((s) => s.states);

  // On-phone first, ordered once the store has been read: rows must not jump while Download all lands.
  // The sort is stable, so the rest keeps the module's order; until then the module's order shows.
  const [order, setOrder] = useState<string[] | null>(null);
  useEffect(() => {
    let alive = true;
    const sorted = () => {
      const have = (c: string) => Number(useLanguageModels.getState().states[c] === 'onPhone');
      return [...allModelCodes()].sort((a, b) => have(b) - have(a));
    };
    void refreshModels().then(
      () => alive && setOrder(sorted()),
      () => alive && setOrder(sorted()),
    );
    return () => {
      alive = false;
    };
  }, []);

  const required = useMemo(() => new Set(requiredModels(appLanguage)), [appLanguage]);
  const stateOf = (code: string): ModelState => states[code] ?? 'missing';
  const codes = order ?? allModelCodes();
  const anyMissing = codes.some((c) => stateOf(c) === 'missing');
  const nameOf = endonym;

  return (
    <View style={{ flex: 1, backgroundColor: colors.base }}>
      <View style={{ flex: 1, paddingTop: insets.top }}>
        <DrillDownHeader title={t('browser.languages.row')} onBack={onBack} backTestID="page-languages-back" />
        <ScrollView
          className="flex-1"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: endClearance }}
        >
          <View style={{ marginBottom: 12 }}>
            <Help>{t('browser.languages.statement')}</Help>
          </View>
          {codes.map((code) => {
            const state = stateOf(code);
            const locked = required.has(code);
            return (
              <View key={code} testID={`page-language-${code}`} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 16 }}>
                <Text style={{ flex: 1, color: colors.ink, fontSize: 16 }}>{nameOf(code)}</Text>
                {state === 'onPhone' ? (
                  <>
                    <Text style={{ color: colors.ink2, fontSize: 14 }}>{t('browser.languages.onPhone')}</Text>
                    {locked ? (
                      <View style={{ width: 44 }} />
                    ) : (
                      <Pressable
                        testID={`page-language-delete-${code}`}
                        onPress={() => void deleteModel(code)}
                        accessibilityRole="button"
                        accessibilityLabel={t('browser.languages.delete', { language: nameOf(code) })}
                        style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
                      >
                        <MaterialIcons name="close" size={20} color={colors.ink2} />
                      </Pressable>
                    )}
                  </>
                ) : state === 'getting' ? (
                  <Text testID={`page-language-getting-${code}`} style={{ color: colors.ink2, fontSize: 14 }}>
                    {t('browser.languages.getting')}
                  </Text>
                ) : (
                  <Pressable
                    testID={`page-language-get-${code}`}
                    onPress={() => void getModel(code, { urgent: true })}
                    accessibilityRole="button"
                    accessibilityLabel={t('browser.languages.getA11y', { language: nameOf(code) })}
                    style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 6, paddingLeft: 8 }}
                  >
                    <Text style={{ color: colors.ink, fontSize: 14 }}>{t('browser.languages.get')}</Text>
                    <MaterialIcons name="file-download" size={20} color={colors.ink} />
                  </Pressable>
                )}
              </View>
            );
          })}
          {anyMissing ? (
            <Pressable
              testID="page-languages-all"
              onPress={() => getAllModels()}
              accessibilityRole="button"
              style={{ marginTop: 16, minHeight: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink }}
            >
              <Text style={{ color: colors.base, fontSize: 17, fontWeight: '600' }}>
                {t('browser.languages.downloadAll', { size: formatModelSize(missingDownloadBytes(), appLanguage) })}
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </View>
    </View>
  );
};

export default PageLanguagesScreen;
