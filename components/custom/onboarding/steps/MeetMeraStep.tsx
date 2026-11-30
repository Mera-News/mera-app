// Screen 06, Meet Mera: the live mark, one line in her voice and "Let's start". The flow warms the
// models and starts the persona load at mount (a failure there is silent), so nothing here waits on
// them and the button is never blocked.
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import MeraLogo from '@/components/custom/MeraLogo';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { Appear } from '@/components/ui/appear';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import type { MeetMeraProps } from '../flow/step-props';

export default function MeetMeraStep({ onStart }: MeetMeraProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[styles.root, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}
      testID="onboarding-meet"
    >
      <View style={styles.body}>
        <View {...DECORATIVE_ICON_A11Y}>
          <MeraLogo size={96} animated scrollCards />
        </View>
        <Appear rise={0}>
          <Text style={[styles.line, { color: colors.ink }, dir.text]}>
            {t('onboarding.v2.meet.line')}
          </Text>
        </Appear>
      </View>
      <Pressable
        onPress={onStart}
        accessibilityRole="button"
        accessibilityLabel={t('onboarding.v2.meet.start')}
        style={[styles.button, { backgroundColor: colors.ink }]}
        testID="onboarding-start"
      >
        <Text style={[styles.buttonText, { color: colors.base }]}>
          {t('onboarding.v2.meet.start')}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 20, justifyContent: 'space-between' },
  body: { flex: 1, justifyContent: 'center', gap: 28 },
  line: { fontSize: 24, lineHeight: 32, fontWeight: '600' },
  button: { minHeight: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
});
