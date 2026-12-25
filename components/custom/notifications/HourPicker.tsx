// When Mera may notify, for the onboarding step and Settings > Notifications (owner: one picker). One
// hour wheel with Save under it; Save works at once for the hour shown, adds it and closes the
// wheel. Saved hours show as chips ending in "+ Add", which reopens the wheel on the next free hour (in
// setup a second tap closes it); a
// tapped chip offers Remove. It saves nothing itself: the host gets the new sorted list, and `onSave`
// after each Save (onboarding asks for permission there).
// Times show in the phone's 12 or 24 hour setting and the language's digits.
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { formatClockTime } from '@/lib/subscription/clock-time';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';

import HourChips from './HourChips';
import HourWheel from './HourWheel';

const WHEEL_START = 8;

const sorted = (hours: readonly number[]) => [...hours].sort((a, b) => a - b);

interface HourPickerProps {
  hours: readonly number[];
  onChange: (hours: number[]) => void;
  onSave?: () => void;
  /** Given by the setup step, whose own Continue stands down while the wheel is open. With it, times
   *  already stored also start the wheel closed. */
  onWheelChange?: (open: boolean) => void;
}

export default function HourPicker({ hours, onChange, onSave, onWheelChange }: HourPickerProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const language = useAppLanguage();
  const [wheelHour, setWheelHour] = useState(WHEEL_START);
  const [selected, setSelected] = useState<number | null>(null);
  // Null until the reader saves or adds.
  const [asked, setWheelOpen] = useState<boolean | null>(null);
  // With no time there are no chips and no "+ Add", so the wheel stands.
  const wheelOpen = hours.length === 0 || (asked ?? !onWheelChange);
  useEffect(() => {
    onWheelChange?.(wheelOpen);
  }, [wheelOpen, onWheelChange]);

  const format = (h: number) =>
    formatClockTime(new Date(2000, 0, 1, h).getTime(), language) ?? `${h}:00`;

  const save = () => {
    if (!hours.includes(wheelHour)) onChange(sorted([...hours, wheelHour]));
    setWheelOpen(false);
    setSelected(null);
    onSave?.();
  };

  // "+ Add" reopens the wheel on the wheel's hour, or the next free hour after it when that one is taken.
  const add = () => {
    // Setup only: its Continue is away while the wheel is open, so "+ Add" also closes it.
    if (onWheelChange && wheelOpen) return setWheelOpen(false);
    const free = Array.from({ length: 24 }, (_, i) => (wheelHour + i) % 24).find((h) => !hours.includes(h));
    if (free === undefined) return;
    setWheelHour(free);
    setWheelOpen(true);
    setSelected(null);
  };

  const remove = () => {
    if (selected === null) return;
    onChange(hours.filter((x) => x !== selected));
    setSelected(null);
  };

  return (
    <View style={styles.root}>
      {hours.length > 0 ? (
        <HourChips
          hours={hours}
          selected={selected}
          format={format}
          onSelect={(h) => setSelected(h === selected ? null : h)}
          onAdd={add}
          addOpen={wheelOpen}
        />
      ) : null}
      {wheelOpen ? (
        <>
          <HourWheel
            hour={wheelHour}
            onChange={setWheelHour}
            format={format}
            label={t('onboarding.v2.notify.hour')}
            testID="hour-picker-wheel"
          />
          <Pressable
            onPress={save}
            accessibilityRole="button"
            style={[styles.button, { backgroundColor: colors.ink, borderColor: colors.ink }]}
            testID="hour-picker-save"
          >
            <Text style={[styles.buttonText, { color: colors.base }]}>{t('common.save')}</Text>
          </Pressable>
        </>
      ) : null}
      {selected !== null ? (
        <Pressable onPress={remove} accessibilityRole="button" style={styles.remove} testID="hour-picker-remove">
          <Text style={[styles.removeText, { color: colors.ink2 }]}>
            {t('onboarding.v2.notify.remove', { time: format(selected) })}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 20 },
  remove: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  removeText: { fontSize: 17, lineHeight: 26, fontWeight: '600', textDecorationLine: 'underline' },
  button: {
    minHeight: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 17, lineHeight: 26, fontWeight: '600' },
});
