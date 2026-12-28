// When Mera may notify, in Settings > Notifications, which is also setup's reminder question. One
// hour wheel with Save under it; no hour is chosen until the reader turns it or taps a row, and Save is
// off until then. Save adds the hour and closes the wheel. Saved hours show as chips ending in "+ Add",
// which opens the wheel again, fresh; a tapped chip offers Remove. It saves nothing itself: the host gets
// the new sorted list, and `onSave` after each Save (setup asks for permission there).
// Times show in the phone's 12 or 24 hour setting and the language's digits.
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { setSetupAsked } from '@/lib/setup/setup-store';
import { formatClockTime } from '@/lib/subscription/clock-time';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';

import { SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';

import SetupSpot, { useSetupSpot } from '@/components/custom/setup/SetupSpot';

import HourChips from './HourChips';
import HourWheel from './HourWheel';

const sorted = (hours: readonly number[]) => [...hours].sort((a, b) => a - b);

interface HourPickerProps {
  hours: readonly number[];
  onChange: (hours: number[]) => void;
  onSave?: () => void;
  /** Setup's reminder question: what works is lit. */
  inSetup?: boolean;
}

export default function HourPicker({ hours, onChange, onSave, inSetup = false }: HourPickerProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const language = useAppLanguage();
  const [wheelHour, setWheelHour] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  // Null until the reader saves or adds.
  const [asked, setWheelOpen] = useState<boolean | null>(null);
  // With no time there are no chips and no "+ Add", so the wheel stands.
  const wheelOpen = hours.length === 0 || (asked ?? true);

  const saveSpot = useSetupSpot({ name: 'save', level: inSetup && wheelOpen && (wheelHour === null ? null : 'next'), r: 26 });
  const removeSpot = useSetupSpot({ name: 'remove', level: inSetup && selected !== null && null });

  const format = (h: number) =>
    formatClockTime(new Date(2000, 0, 1, h).getTime(), language) ?? `${h}:00`;

  const save = () => {
    if (wheelHour === null) return;
    if (!hours.includes(wheelHour)) onChange(sorted([...hours, wheelHour]));
    setWheelHour(null);
    setWheelOpen(false);
    setSelected(null);
    onSave?.();
  };

  const turn = (hour: number) => {
    // An hour chosen takes setup's "are you sure" back.
    if (inSetup) setSetupAsked(false);
    setWheelHour(hour);
  };

  const add = () => {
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
          inSetup={inSetup}
        />
      ) : null}
      {wheelOpen ? (
        <>
          <SetupSpot name="wheel" level={inSetup && (wheelHour === null ? 'next' : null)} r={16}>
            <HourWheel
              hour={wheelHour}
              onChange={turn}
              format={format}
              label={t('onboarding.v2.notify.hour')}
              testID="hour-picker-wheel"
            />
          </SetupSpot>
          <Pressable
            {...saveSpot}
            onPress={save}
            disabled={wheelHour === null}
            accessibilityRole="button"
            accessibilityState={{ disabled: wheelHour === null }}
            style={[
              styles.button,
              wheelHour === null
                ? { backgroundColor: colors.surface, borderColor: colors.line }
                : { backgroundColor: colors.ink, borderColor: colors.ink },
            ]}
            testID="hour-picker-save"
          >
            <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.buttonText, { color: wheelHour === null ? colors.ink3 : colors.base }]}>{t('common.save')}</Text>
          </Pressable>
        </>
      ) : null}
      {selected !== null ? (
        <Pressable {...removeSpot} onPress={remove} accessibilityRole="button" style={styles.remove} testID="hour-picker-remove">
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
