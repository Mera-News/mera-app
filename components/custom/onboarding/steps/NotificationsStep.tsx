// Step 5, notifications (boards 17, 17b): "Remind me to catch up on my news at" with the hours as
// chips. A tap on a chip opens one hour wheel under it (whole hours only, decision 3). "Turn on
// notifications" asks the OS; ANY answer finishes onboarding (decision 13). A permission the phone
// already refused shows Open Settings and lets the reader carry on. Times show in the phone's 12 or
// 24 hour setting and the language's digits. Mera never guesses times from use.
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useNotificationSettings } from '@/components/custom/config-mera/useNotificationSettings';
import { useToast } from '@/components/ui/toast';
import { AccountService } from '@/lib/account-service';
import { convertUTCHoursToLocal } from '@/lib/algorithms/notificationSlotUtils';
import { formatClockTime } from '@/lib/subscription/clock-time';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';

import { useCloseOnBack } from '../flow/back';
import { useOnboardingDirection } from '../flow/direction';
import type { NotificationsStepProps } from '../flow/step-props';
import HourChips from '../parts/HourChips';
import HourWheel from '../parts/HourWheel';

const DEFAULT_HOURS = [8, 18];

const sorted = (hours: readonly number[]) => [...hours].sort((a, b) => a - b);

export default function NotificationsStep({ userId, onFinish }: NotificationsStepProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const language = useAppLanguage();
  const toast = useToast();
  const [hours, setHours] = useState<number[]>(DEFAULT_HOURS);
  const [selected, setSelected] = useState<number | null>(null);
  const edited = useRef(false);
  const settings = useNotificationSettings({ isOnboarding: true, initialHours: [], toast });

  const format = (h: number) =>
    formatClockTime(new Date(2000, 0, 1, h).getTime(), language) ?? `${h}:00`;

  // A stored window replaces the defaults, never what the reader has already changed.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const persona = await AccountService.getUserPersona(userId);
        const window = persona?.preferredNotificationWindow;
        if (!cancelled && !edited.current && window?.length)
          setHours(sorted(convertUTCHoursToLocal(window)));
      } catch {
        // The defaults stand.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useCloseOnBack(selected !== null, () => setSelected(null));

  const change = (next: number[]) => {
    edited.current = true;
    setHours(sorted(next));
  };

  const add = () => {
    const free = [
      12, 9, 15, 20, 7, 10, 11, 13, 14, 16, 17, 19, 21, 22, 23, 0, 1, 2, 3, 4, 5, 6,
    ].find((h) => !hours.includes(h));
    if (free === undefined) return;
    change([...hours, free]);
    setSelected(free);
  };

  const move = (to: number) => {
    if (selected === null || to === selected || hours.includes(to)) return;
    change(hours.map((h) => (h === selected ? to : h)));
    setSelected(to);
  };

  const turnOn = async () => {
    // Any OS answer finishes; the hook has already told the reader if it failed.
    await settings.handleEnableNotifications();
    onFinish(sorted(hours));
  };

  const button = (
    label: string,
    onPress: () => void,
    enabled: boolean,
    testID: string,
    filled = true,
  ) => (
    <Pressable
      onPress={enabled ? onPress : undefined}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      style={[
        styles.button,
        filled
          ? {
              backgroundColor: enabled ? colors.ink : colors.surfaceRaised,
              borderColor: enabled ? colors.ink : colors.line,
            }
          : { borderColor: colors.line },
      ]}
      testID={testID}
    >
      <Text
        style={[
          styles.buttonText,
          { color: filled ? (enabled ? colors.base : colors.ink3) : colors.ink },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );

  return (
    <View style={styles.root} testID="onboarding-notifications">
      <Text style={[styles.sentence, { color: colors.ink }, dir.text]}>
        {t('onboarding.v2.notify.sentence')}
      </Text>
      <HourChips
        hours={hours}
        selected={selected}
        format={format}
        onSelect={(h) => setSelected(h === selected ? null : h)}
        onRemove={(h) => {
          change(hours.filter((x) => x !== h));
          if (selected === h) setSelected(null);
        }}
        onAdd={add}
      />
      {selected !== null ? (
        <HourWheel
          hour={selected}
          onChange={move}
          format={format}
          label={t('onboarding.v2.notify.hour')}
          testID="onboarding-hour-wheel"
        />
      ) : null}
      {settings.osRefused ? (
        <View style={styles.denied}>
          <Text style={[styles.faint, { color: colors.ink2 }, dir.text]}>
            {t('onboarding.v2.notify.denied')}
          </Text>
          {button(
            t('onboarding.v2.notify.openSettings'),
            settings.openDeviceSettings,
            true,
            'onboarding-open-settings',
            false,
          )}
          {button(
            t('onboarding.v2.notify.continue'),
            () => onFinish(sorted(hours)),
            true,
            'onboarding-notify-continue',
          )}
        </View>
      ) : (
        button(
          t('onboarding.v2.notify.turnOn'),
          () => void turnOn(),
          hours.length > 0 && !settings.isEnabling,
          'onboarding-turn-on',
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 20 },
  sentence: { fontSize: 30, lineHeight: 38, fontWeight: '600' },
  denied: { gap: 12 },
  faint: { fontSize: 15, lineHeight: 21 },
  button: {
    minHeight: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
});
