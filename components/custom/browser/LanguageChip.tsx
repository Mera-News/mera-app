// The top bar's language chip: the page's language, or the one it is shown in. It glows crimson while
// a translation is shown or made (the bar beside it says Translating or Sharpening), and spins while a
// language is fetched. While lit it leads with where the page is translated: a cloud for Private cloud,
// a phone for this phone.

import { Text } from '@/components/ui/text';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, View } from 'react-native';

export interface LanguageChipProps {
  mode: 'original' | 'translated' | 'getting';
  name: string;
  /** The page's own language, which stays true whatever the chip shows. */
  pageName: string;
  /** Where this page was translated, as the translator decided it, not the stored setting. */
  engine: 'cloud' | 'device';
  expanded: boolean;
  onPress: () => void;
}

const LanguageChipBase: React.FC<LanguageChipProps> = ({ mode, name, pageName, engine, expanded, onPress }) => {
  const { t } = useTranslation();
  const colors = useColors();
  const moves = useMotionAllowed();
  const lit = mode === 'translated';

  return (
    <Pressable
      testID="browser-lang-chip"
      accessibilityRole="button"
      accessibilityLabel={t('browser.lang.chipLabel', { language: pageName })}
      accessibilityValue={
        mode === 'original' ? undefined : { text: lit ? t(engine === 'cloud' ? 'browser.lang.shownCloud' : 'browser.lang.shownDevice', { language: name }) : name }
      }
      accessibilityState={{ expanded, busy: mode === 'getting' }}
      onPress={onPress}
      style={{ minHeight: 44, justifyContent: 'center', flexShrink: 0, maxWidth: 150 }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          paddingHorizontal: 10,
          paddingVertical: 4,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: lit ? colors.accentMark : colors.line,
          overflow: 'hidden',
        }}
      >
        {lit ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.accentMark, opacity: 0.105 }} /> : null}
        {mode === 'getting' ? (
          // On Lite nothing loops: a still glyph, and the status line carries the state.
          moves ? <ActivityIndicator size="small" color={colors.ink2} style={{ transform: [{ scale: 0.7 }] }} /> : <MaterialIcons name="file-download" size={12} color={colors.ink2} />
        ) : null}
        {lit ? <MaterialIcons testID={`browser-lang-engine-${engine}`} name={engine === 'cloud' ? 'cloud' : 'smartphone'} size={12} color={colors.ink} /> : null}
        <Text numberOfLines={1} style={{ flexShrink: 1, color: lit ? colors.ink : colors.ink2, fontSize: 13, lineHeight: 18, fontWeight: '600' }}>
          {name}
        </Text>
      </View>
    </Pressable>
  );
};

export default React.memo(LanguageChipBase);
