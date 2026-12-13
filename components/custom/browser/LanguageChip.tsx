// The top bar's language chip: the page's language, or the one it is shown in. It glows crimson while
// a translation is shown, pulses blue with the bar's sweep while one is made (Lite too, owner; only
// Reduce Motion stills it), and spins while a language is fetched. While lit it leads with where the
// page is translated: a cloud for Private cloud, a phone for this phone.

import { Text } from '@/components/ui/text';
import { systemReduceMotion, useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Animated, Easing, Pressable, View } from 'react-native';

export interface LanguageChipProps {
  mode: 'original' | 'translated' | 'translating' | 'sharpening' | 'getting';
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
  const glow = useRef(new Animated.Value(mode === 'original' ? 0 : 0.35)).current;
  const lit = mode !== 'original' && mode !== 'getting';
  const sharpening = mode === 'sharpening';
  const translating = mode === 'translating';
  const pulses = translating && !systemReduceMotion();
  const hue = translating ? colors.info : colors.accentMark;

  useEffect(() => {
    if (!pulses) {
      glow.setValue(lit ? 0.35 : 0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 0.7, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0.25, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulses, lit, glow]);

  return (
    <Pressable
      testID="browser-lang-chip"
      accessibilityRole="button"
      accessibilityLabel={t('browser.lang.chipLabel', { language: pageName })}
      accessibilityValue={
        mode === 'original' ? undefined : sharpening ? { text: t('browser.chip.sharpeningA11y') } : { text: mode === 'translated' ? t(engine === 'cloud' ? 'browser.lang.shownCloud' : 'browser.lang.shownDevice', { language: name }) : name }
      }
      accessibilityState={{ expanded, busy: mode === 'translating' || mode === 'sharpening' || mode === 'getting' }}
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
          borderColor: lit ? hue : colors.line,
          overflow: 'hidden',
        }}
      >
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: hue, opacity: Animated.multiply(glow, 0.3) }} />
        {mode === 'getting' ? (
          // On Lite nothing loops: a still glyph, and the status line carries the state.
          moves ? <ActivityIndicator size="small" color={colors.ink2} style={{ transform: [{ scale: 0.7 }] }} /> : <MaterialIcons name="file-download" size={12} color={colors.ink2} />
        ) : null}
        {sharpening && moves && !systemReduceMotion() ? <ActivityIndicator testID="browser-lang-sharpening" size="small" color={colors.ink} style={{ transform: [{ scale: 0.7 }] }} /> : null}
        {lit && !(sharpening && moves && !systemReduceMotion()) ? <MaterialIcons testID={`browser-lang-engine-${engine}`} name={engine === 'cloud' ? 'cloud' : 'smartphone'} size={12} color={colors.ink} /> : null}
        <Text numberOfLines={1} style={{ flexShrink: 1, color: lit ? colors.ink : colors.ink2, fontSize: 13, lineHeight: 18, fontWeight: '600' }}>
          {sharpening ? t('browser.chip.sharpening') : name}
        </Text>
      </View>
    </Pressable>
  );
};

export default React.memo(LanguageChipBase);
