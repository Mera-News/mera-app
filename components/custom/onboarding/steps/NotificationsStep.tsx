// Step 5, notifications (boards 17, 17d): "Remind me to catch up on my news at" over one hour wheel with
// Save under it, off until the reader turns the wheel. Save adds the hour and, the first time only and only
// while the phone has not decided, asks it for permission. Saved hours show as chips ending in "+ Add",
// which reopens the wheel on the next free hour; a tapped chip offers Remove. The floating Continue then
// finishes to the Feed. A refused permission keeps the hours (they reach the server either way) and says
// so in one quiet line; Continue still finishes. Skip in the top bar finishes with no hours.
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

  // The wheel shows, with Save off until the reader turns it; after a Save it closes until "+ Add".
  const [wheelOpen, setWheelOpen] = useState(true);
  const [picked, setPicked] = useState(false);
  const asked = useRef(false);
  const turn = (h: number) => {
    setWheelHour(h);
    setPicked(true);
  };

  // Save adds the hour, and the first Save asks the phone, only while it has not decided yet.
  const save = async () => {
    if (!hours.includes(wheelHour)) change([...hours, wheelHour]);
    setWheelOpen(false);
    setPicked(false);
    setSelected(null);
    if (!asked.current && !settings.notificationsEnabled && !settings.osRefused) {
      asked.current = true;
      await settings.handleEnableNotifications();
    }
  };

  // "+ Add" reopens the wheel on the wheel's hour, or the next free hour after it when that one is taken.
  const add = () => {
    const free = Array.from({ length: 24 }, (_, i) => (wheelHour + i) % 24).find((h) => !hours.includes(h));
    if (free === undefined) return;
    setWheelHour(free);
    setPicked(true);
    setWheelOpen(true);
    setSelected(null);
  };

  const remove = () => {
    if (selected === null) return;
    change(hours.filter((x) => x !== selected));
    setSelected(null);
  };

  // After a Save the floating Continue finishes to the Feed; the hours are kept whatever the phone said.
  useContinue(hours.length > 0 ? { enabled: !settings.isEnabling, onPress: () => onFinish(sorted(hours)) } : null);

  return (
    <View style={styles.root} testID="onboarding-notifications">
      <Text style={[styles.sentence, { color: colors.ink }, dir.text]}>
        {t('onboarding.v2.notify.sentence')}
      </Text>
      {hours.length > 0 ? (
        <HourChips
          hours={hours}
          selected={selected}
          format={format}
          onSelect={(h) => setSelected(h === selected ? null : h)}
          onAdd={add}
        />
      ) : null}
      {wheelOpen ? (
        <>
          <HourWheel
            hour={wheelHour}
            onChange={turn}
            format={format}
            label={t('onboarding.v2.notify.hour')}
            testID="onboarding-hour-wheel"
          />
          <Pressable
            onPress={() => void save()}
            disabled={!picked}
            accessibilityRole="button"
            accessibilityState={{ disabled: !picked }}
            style={[
              styles.button,
              picked
                ? { backgroundColor: colors.ink, borderColor: colors.ink }
                : { backgroundColor: colors.surface, borderColor: colors.line },
            ]}
            testID="onboarding-hour-save"
          >
            <Text style={[styles.buttonText, { color: picked ? colors.base : colors.ink3 }]}>{t('common.save')}</Text>
          </Pressable>
        </>
      ) : null}
      {selected !== null ? (
        <Pressable onPress={remove} accessibilityRole="button" style={styles.remove} testID="onboarding-hour-remove">
          <Text style={[styles.removeText, { color: colors.ink2 }]}>
            {t('onboarding.v2.notify.remove', { time: format(selected) })}
          </Text>
        </Pressable>
      ) : null}
      {settings.osRefused ? (
        <Text style={[styles.faint, { color: colors.ink2 }, dir.text]} testID="onboarding-notify-denied">
          {t('onboarding.v2.notify.denied')}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 20 },
  sentence: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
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
