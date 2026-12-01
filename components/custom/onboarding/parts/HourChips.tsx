// The reminder times as chips, with a last dashed "+ Add". A tap on a chip selects it (the wheel
// under the row edits it, owned by the step); removing is the step's link under the wheel, so
// a chip has no x.
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';

interface HourChipsProps {
  hours: readonly number[];
  selected: number | null;
  format: (hour: number) => string;
  onSelect: (hour: number) => void;
  onAdd: () => void;
}

export default function HourChips({ hours, selected, format, onSelect, onAdd }: HourChipsProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  return (
    <View style={[styles.wrap, { flexDirection: dir.row }]}>
      {hours.map((h) => {
        const on = h === selected;
        const time = format(h);
        return (
          <Pressable
            key={h}
            onPress={() => onSelect(h)}
            accessibilityRole="button"
            accessibilityLabel={t(on ? 'onboarding.v2.notify.chipEditingA11y' : 'onboarding.v2.notify.chipA11y', { time })}
            accessibilityState={{ selected: on }}
            style={[
              styles.chip,
              { borderColor: on ? colors.accentMark : colors.line, borderWidth: on ? 2 : 1 },
            ]}
            testID={`onboarding-hour-${h}`}
          >
            <Text style={[styles.chipText, { color: on ? colors.ink : colors.ink2 }]}>{time}</Text>
          </Pressable>
        );
      })}
      <Pressable
        onPress={onAdd}
        accessibilityRole="button"
        accessibilityLabel={t('onboarding.v2.notify.addA11y')}
        style={[styles.chip, { borderColor: colors.line, borderStyle: 'dashed' }]}
        testID="onboarding-hour-add"
      >
        <Text style={[styles.chipText, { color: colors.ink3 }]}>{`+ ${t('onboarding.v2.notify.add')}`}</Text>
      </Pressable>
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
