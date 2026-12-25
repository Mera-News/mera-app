// Step 5, notifications (boards 17, 17d): "Remind me to catch up on my news at" over the shared HourPicker
// (Settings > Notifications draws the same one). The first Save, only while the phone has not decided, asks
// it for permission. The floating Continue then finishes to the Feed; it is away while the wheel is open, so
// there is one main button. A refused permission keeps the hours
// (they reach the server either way), says so in one quiet line with Open Device Settings under it, and
// Continue still finishes. Skip in the top bar finishes with no hours. Mera never guesses times from use.
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useNotificationSettings } from '@/components/custom/config-mera/useNotificationSettings';
import HourPicker from '@/components/custom/notifications/HourPicker';
import { useToast } from '@/components/ui/toast';
import { AccountService } from '@/lib/account-service';
import { convertUTCHoursToLocal } from '@/lib/algorithms/notificationSlotUtils';
import { useColors } from '@/lib/theme/tokens';

import { useContinue } from '../flow/continue';
import { useOnboardingDirection } from '../flow/direction';
import type { NotificationsStepProps } from '../flow/step-props';

const sorted = (hours: readonly number[]) => [...hours].sort((a, b) => a - b);

export default function NotificationsStep({ userId, onFinish }: NotificationsStepProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const toast = useToast();
  const [hours, setHours] = useState<number[]>([]);
  const edited = useRef(false);
  const [wheelOpen, setWheelOpen] = useState(true);
  const settings = useNotificationSettings({ isOnboarding: true, toast });

  // A stored window replaces the empty start, never what the reader has already changed.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const persona = await AccountService.getUserPersona(userId);
        const window = persona?.preferredNotificationWindow;
        if (!cancelled && !edited.current && window?.length)
          setHours(sorted(convertUTCHoursToLocal(window)));
      } catch {
        // The empty start stands.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const change = (next: number[]) => {
    edited.current = true;
    setHours(next);
  };

  // The first Save asks the phone, only while it has not decided yet.
  const asked = useRef(false);
  const ask = () => {
    if (asked.current || settings.notificationsEnabled || settings.osRefused) return;
    asked.current = true;
    void settings.handleEnableNotifications();
  };

  // After a Save the floating Continue finishes to the Feed; the hours are kept whatever the phone said.
  useContinue(hours.length > 0 && !wheelOpen ? { enabled: !settings.isEnabling, onPress: () => onFinish(sorted(hours)) } : null);

  return (
    <View style={styles.root} testID="onboarding-notifications">
      <Text style={[styles.sentence, { color: colors.ink }, dir.text]}>
        {t('onboarding.v2.notify.sentence')}
      </Text>
      <HourPicker hours={hours} onChange={change} onSave={ask} onWheelChange={setWheelOpen} />
      {settings.osRefused ? (
        <View style={styles.root}>
          <Text style={[styles.faint, { color: colors.ink2 }, dir.text]} testID="onboarding-notify-denied">
            {t('onboarding.v2.notify.denied')}
          </Text>
          <Pressable
            onPress={settings.openDeviceSettings}
            accessibilityRole="button"
            style={[styles.button, { borderColor: colors.line }]}
            testID="onboarding-open-settings"
          >
            <Text style={[styles.buttonText, { color: colors.ink }]}>{t('notifications.openDeviceSettings')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 20 },
  sentence: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
  faint: { fontSize: 15, lineHeight: 22 },
  button: {
    minHeight: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 17, lineHeight: 26, fontWeight: '600' },
});
