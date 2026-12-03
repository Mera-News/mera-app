import { PanelRow } from '@/components/custom/browser/BrowserPanel';
import { SHEET } from '@/components/custom/cards/sheet-metrics';
import { Text } from '@/components/ui/text';
import type { LanguageOption } from '@/lib/browser/language-options';
import { useColors } from '@/lib/theme/tokens';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

export interface BrowserLanguagePanelProps {
  /** The page's own language, written in itself. */
  pageName: string;
  /** The language the page is shown in, or null for the original. */
  current: string | null;
  options: LanguageOption[];
  onPick: (code: string) => void;
}

/** "Show this page in": the original, then each language this phone can translate the page into. */
const BrowserLanguagePanelBase: React.FC<BrowserLanguagePanelProps> = ({ pageName, current, options, onPick }) => {
  const { t } = useTranslation();
  const colors = useColors();
  const shown = current ? options.find((o) => o.code === current) : undefined;
  return (
    <View>
      <Text style={[SHEET.label, { color: colors.ink3, paddingHorizontal: SHEET.rowInset, paddingTop: SHEET.section, paddingBottom: SHEET.gap }]}>{t('browser.lang.title')}</Text>
      <PanelRow testID="browser-lang-original" radio selected={!current} label={pageName} detail={t('browser.lang.original')} accessibilityLabel={`${pageName}, ${t('browser.lang.original')}`} onPress={() => onPick('original')} />
      {current ? (
        <PanelRow testID={`browser-lang-${current}`} radio selected label={shown?.native ?? current} trailingIcon="check" onPress={() => onPick(current)} />
      ) : null}
      {options
        .filter((o) => o.code !== current)
        .map((o) => (
          <PanelRow
            key={o.code}
            testID={`browser-lang-${o.code}`}
            radio
            selected={false}
            label={o.native}
            trailingIcon={o.installed ? undefined : 'file-download'}
            accessibilityLabel={o.installed ? o.native : `${o.native}, ${t('browser.lang.notOnPhone')}`}
            onPress={() => onPick(o.code)}
          />
        ))}
    </View>
  );
};

export default React.memo(BrowserLanguagePanelBase);
