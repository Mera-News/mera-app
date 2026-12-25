// What the two places that offer the trial share (the locked For You screen and setup's trial page):
// the start itself with its failure line, and the pill button.
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Platform, View } from 'react-native';

import { SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';
import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { startTrial, type TrialStartResult } from '@/lib/subscription/trial';
import { useColors } from '@/lib/theme/tokens';

export function useTrialStart() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Exclude<TrialStartResult, 'started'> | null>(null);
  const noticeText = notice ? t(notice === 'used' ? 'errors.somethingWentWrong' : notice === 'offline' ? 'errors.networkError' : 'trial.failed') : null;
  // accessibilityLiveRegion is Android only.
  useEffect(() => {
    if (noticeText && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(noticeText);
  }, [noticeText]);
  const start = async (): Promise<TrialStartResult> => {
    setBusy(true);
    setNotice(null);
    const result = await startTrial();
    setBusy(false);
    if (result !== 'started') setNotice(result);
    return result;
  };
  return { busy, noticeText, start };
}

export function TrialButton({ testID, label, busy = false, secondary = false, onPress }: { testID: string; label: string; busy?: boolean; secondary?: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ busy, disabled: busy }} testID={testID}>
      {/* Static style on an inner View: a function style on a Pressable is dropped on device. */}
      <View
        style={{
          // Grows with large text and long languages; one line stays 52 tall.
          minHeight: 52,
          paddingHorizontal: 16,
          paddingVertical: 8,
          borderRadius: 26,
          borderWidth: 1,
          borderColor: secondary ? colors.ink : colors.accent,
          backgroundColor: secondary ? undefined : colors.accent,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: busy ? 0.7 : 1,
        }}
      >
        <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={{ textAlign: 'center', color: secondary ? colors.ink : colors.onAccent, fontSize: 17, lineHeight: 24, fontWeight: '600' }}>{label}</Text>
      </View>
    </Pressable>
  );
}
