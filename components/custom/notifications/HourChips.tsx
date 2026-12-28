// The reminder times as chips, with a last dashed "+ Add". A tap on a chip selects it; removing is
// HourPicker's link under the wheel, so a chip has no x.
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import SetupSpot from '@/components/custom/setup/SetupSpot';

import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';

interface HourChipsProps {
  hours: readonly number[];
  selected: number | null;
  format: (hour: number) => string;
  onSelect: (hour: number) => void;
  onAdd: () => void;
  /** The wheel under "+ Add" is open. */
  addOpen: boolean;
  inSetup: boolean;
}

export default function HourChips({ hours, selected, format, onSelect, onAdd, addOpen, inSetup }: HourChipsProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  return (
    <View style={[styles.wrap, { flexDirection: dir.row }]}>
      {hours.map((h) => {
        const on = h === selected;
        const time = format(h);
        return (
          <SetupSpot key={h} name={`hour:${h}`} level={inSetup && (addOpen ? 'marked' : 'quiet')} r={22}>
            <Pressable
              onPress={() => onSelect(h)}
              accessibilityRole="button"
              accessibilityLabel={t(on ? 'onboarding.v2.notify.chipEditingA11y' : 'onboarding.v2.notify.chipA11y', { time })}
              accessibilityState={{ selected: on }}
              // Never crimson: in setup that colour says "are you sure".
              style={[styles.chip, { borderColor: on ? colors.ink : colors.line, borderWidth: on ? 2 : 1 }]}
              testID={`hour-picker-${h}`}
            >
              <Text style={[styles.chipText, { color: on ? colors.ink : colors.ink2 }]}>{time}</Text>
            </Pressable>
          </SetupSpot>
        );
      })}
      <SetupSpot name="addHour" level={inSetup && (addOpen ? null : 'quiet')} r={22}>
        <Pressable
          onPress={onAdd}
          accessibilityRole="button"
          accessibilityLabel={t('onboarding.v2.notify.addA11y')}
          accessibilityState={{ expanded: addOpen }}
          style={[styles.chip, { borderColor: colors.line, borderStyle: 'dashed' }]}
          testID="hour-picker-add"
        >
          <Text style={[styles.chipText, { color: colors.ink3 }]}>{`+ ${t('onboarding.v2.notify.add')}`}</Text>
        </Pressable>
      </SetupSpot>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: { fontSize: 17, lineHeight: 26, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
