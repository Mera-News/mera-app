// Step 5, notifications (boards 17, 17d): "Remind me to catch up on my news at", time chips ending in a
// dashed "+ Add", and one hour wheel. The wheel edits the selected chip (with none selected it sets
// the hour "Add" will add); a link under it removes the selected chip. The wide bottom button asks the OS once
// for the chips' hours (the wheel's hour when there is no chip) and ANY answer finishes onboarding
// (decision 13). A permission the phone already refused shows Open Settings, and the button reads Finish.
// Times show in the phone's 12 or 24 hour setting and the language's digits. Mera never guesses times from use.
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

import { useContinue } from '../flow/continue';
import { useOnboardingDirection } from '../flow/direction';
import type { NotificationsStepProps } from '../flow/step-props';
import HourChips from '../parts/HourChips';
import HourWheel from '../parts/HourWheel';

const WHEEL_START = 8;

const sorted = (hours: readonly number[]) => [...hours].sort((a, b) => a - b);

export default function NotificationsStep({ userId, onFinish }: NotificationsStepProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const language = useAppLanguage();
  const toast = useToast();
  const [hours, setHours] = useState<number[]>([]);
  const [wheelHour, setWheelHour] = useState(WHEEL_START);
  const [selected, setSelected] = useState<number | null>(null);
  const edited = useRef(false);
  const settings = useNotificationSettings({ isOnboarding: true, initialHours: [], toast });

  const format = (h: number) =>
    formatClockTime(new Date(2000, 0, 1, h).getTime(), language) ?? `${h}:00`;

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
    setHours(sorted(next));
  };

  // The wheel edits the selected chip; with none selected it sets the hour "Add" will add.
  const turn = (h: number) => {
    setWheelHour(h);
    if (selected === null || h === selected) return;
    change([...hours.filter((x) => x !== selected), h]);
    setSelected(h);
  };

  // "Add" puts the wheel's hour in the row, or the next free hour after it when that one is taken, and
  // selects it, so a reader never has to let go of a chip first. No permission is asked here.
  const add = () => {
    const free = Array.from({ length: 24 }, (_, i) => (wheelHour + i) % 24).find((h) => !hours.includes(h));
    if (free === undefined) return;
    change([...hours, free]);
    setSelected(free);
    setWheelHour(free);
  };

  const remove = () => {
    if (selected === null) return;
    change(hours.filter((x) => x !== selected));
    setSelected(null);
  };

  // With no chip the button still promises to turn them on, so it uses the wheel's hour.
  const finishHours = hours.length > 0 ? hours : [wheelHour];
  const finish = async () => {
    // Permission is asked once; any OS answer finishes (the hook has already told the reader if it failed).
    await settings.handleEnableNotifications();
    onFinish(sorted(finishHours));
  };

  useContinue({
    wide: true,
    label: settings.osRefused ? t('onboarding.v2.notify.finish') : t('onboarding.v2.notify.turnOn'),
    enabled: !settings.isEnabling,
    onPress: () => (settings.osRefused ? onFinish(sorted(finishHours)) : void finish()),
  });

  return (
    <View style={styles.root} testID="onboarding-notifications">
      <Text style={[styles.sentence, { color: colors.ink }, dir.text]}>
        {t('onboarding.v2.notify.sentence')}
      </Text>
      <HourChips
        hours={hours}
        selected={selected}
        format={format}
        // A tap on the selected chip lets go of it, so the wheel can set the next hour to add.
        onSelect={(h) => {
          setSelected(h === selected ? null : h);
          setWheelHour(h);
        }}
        onAdd={add}
      />
      <HourWheel
        hour={wheelHour}
        onChange={turn}
        format={format}
        label={t('onboarding.v2.notify.hour')}
        testID="onboarding-hour-wheel"
      />
      {selected !== null ? (
        <Pressable
          onPress={remove}
          accessibilityRole="button"
          style={styles.remove}
          testID="onboarding-hour-remove"
        >
          <Text style={[styles.removeText, { color: colors.ink2 }]}>
            {t('onboarding.v2.notify.remove', { time: format(selected) })}
          </Text>
        </Pressable>
      ) : null}
      {settings.osRefused ? (
        <View style={styles.denied}>
          <Text style={[styles.faint, { color: colors.ink2 }, dir.text]}>
            {t('onboarding.v2.notify.denied')}
          </Text>
          <Pressable
            onPress={settings.openDeviceSettings}
            accessibilityRole="button"
            accessibilityLabel={t('onboarding.v2.notify.openSettings')}
            style={[styles.button, { borderColor: colors.line }]}
            testID="onboarding-open-settings"
          >
            <Text style={[styles.buttonText, { color: colors.ink }]}>
              {t('onboarding.v2.notify.openSettings')}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 20 },
  sentence: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
  denied: { gap: 12 },
  remove: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  removeText: { fontSize: 17, lineHeight: 26, fontWeight: '600', textDecorationLine: 'underline' },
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
