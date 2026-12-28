// The translation card under the bar, opened by its translate glyph (owner): where the page was translated from, how, and that translations
// can be wrong. No buttons but the chevron; a tap anywhere on it closes it, as does a tap outside.

import { Text } from '@/components/ui/text';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

export interface BrowserInfoCardProps {
  /** The page's own language, named in the app language. */
  source: string;
  engine: 'cloud' | 'device';
  onClose: () => void;
}

const BrowserInfoCardBase: React.FC<BrowserInfoCardProps> = ({ source, engine, onClose }) => {
  const { t } = useTranslation();
  const colors = useColors();
  const body = { color: colors.ink2, fontSize: 15, lineHeight: 21 } as const;
  return (
    // The card as a whole closes on a tap but is not one element: a screen reader reads each line.
    <Pressable
      testID="browser-info-card"
      accessible={false}
      onPress={onClose}
      style={{ paddingHorizontal: 20, paddingTop: 12, gap: 12 }}
    >
      <Text
        accessibilityRole="header"
        style={{ color: colors.ink, fontSize: 17, lineHeight: 24, fontWeight: '600' }}
      >
        {t('browser.info.title', { language: source })}
      </Text>
      <Text testID={`browser-info-${engine}`} style={body}>
        {t(engine === 'cloud' ? 'browser.info.bestQuality' : 'browser.info.onPhone')}
      </Text>
      <Text style={body}>{t('browser.info.mistakes')}</Text>
      <View style={{ alignItems: 'center' }}>
        <Pressable
          testID="browser-info-close"
          accessibilityRole="button"
          accessibilityLabel={t('browser.info.close')}
          onPress={onClose}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
        >
          <MaterialIcons name="keyboard-arrow-up" size={28} color={colors.ink2} />
        </Pressable>
      </View>
    </Pressable>
  );
};

export default React.memo(BrowserInfoCardBase);
