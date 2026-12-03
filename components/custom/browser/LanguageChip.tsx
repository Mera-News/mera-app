// The top bar's language chip: the page's language, or the one it is shown in. It glows while a
// translation is shown, pulses gently while one is made, and spins while a language is fetched.

import { Text } from '@/components/ui/text';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Animated, Easing, Pressable, View } from 'react-native';

export interface LanguageChipProps {
  mode: 'original' | 'translated' | 'translating' | 'getting';
  name: string;
  /** The page's own language, which stays true whatever the chip shows. */
  pageName: string;
  expanded: boolean;
  onPress: () => void;
}

const LanguageChipBase: React.FC<LanguageChipProps> = ({ mode, name, pageName, expanded, onPress }) => {
  const { t } = useTranslation();
  const colors = useColors();
  const moves = useMotionAllowed();
  const glow = useRef(new Animated.Value(mode === 'original' ? 0 : 0.35)).current;
  const lit = mode === 'translated' || mode === 'translating';
  const pulses = mode === 'translating' && moves;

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
      accessibilityValue={mode === 'original' ? undefined : { text: name }}
      accessibilityState={{ expanded, busy: mode === 'translating' || mode === 'getting' }}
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
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.accentMark, opacity: Animated.multiply(glow, 0.3) }} />
        {mode === 'getting' ? (
          // On Lite nothing loops: a still glyph, and the status line carries the state.
          moves ? <ActivityIndicator size="small" color={colors.ink2} style={{ transform: [{ scale: 0.7 }] }} /> : <MaterialIcons name="file-download" size={12} color={colors.ink2} />
        ) : null}
        {lit ? <MaterialIcons name="auto-awesome" size={12} color={colors.ink} /> : null}
        <Text numberOfLines={1} style={{ flexShrink: 1, color: lit ? colors.ink : colors.ink2, fontSize: 13, lineHeight: 18, fontWeight: '600' }}>
          {name}
        </Text>
      </View>
    </Pressable>
  );
};

export default React.memo(LanguageChipBase);
