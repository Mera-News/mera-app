// The reminder times as chips, with "+ Add". A tap on a chip selects it (its wheel opens under the
// row, owned by the step); a small x beside it removes it. The x is a sibling of the chip, never a
// child, because VoiceOver cannot reach a button nested in another.
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';

interface HourChipsProps {
  hours: readonly number[];
  selected: number | null;
  format: (hour: number) => string;
  onSelect: (hour: number) => void;
  onRemove: (hour: number) => void;
  onAdd: () => void;
}

export default function HourChips({
  hours,
  selected,
  format,
  onSelect,
  onRemove,
  onAdd,
}: HourChipsProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  return (
    <View style={[styles.wrap, { flexDirection: dir.row }]}>
      {hours.map((h) => {
        const on = h === selected;
        return (
          <View
            key={h}
            style={[
              styles.chip,
              {
                flexDirection: dir.row,
                borderColor: on ? colors.accentMark : colors.line,
                backgroundColor: colors.surface,
              },
            ]}
          >
            <Pressable
              onPress={() => onSelect(h)}
              accessibilityRole="button"
              accessibilityLabel={format(h)}
              accessibilityState={{ selected: on }}
              style={styles.chipBody}
              testID={`onboarding-hour-${h}`}
            >
              <Text style={[styles.chipText, { color: colors.ink }]}>{format(h)}</Text>
            </Pressable>
            <Pressable
              onPress={() => onRemove(h)}
              accessibilityRole="button"
              accessibilityLabel={t('onboarding.v2.notify.remove', { time: format(h) })}
              style={styles.remove}
              testID={`onboarding-hour-remove-${h}`}
            >
              <MaterialIcons {...DECORATIVE_ICON_A11Y} name="close" size={16} color={colors.ink3} />
            </Pressable>
          </View>
        );
      })}
      <Pressable
        onPress={onAdd}
        accessibilityRole="button"
        accessibilityLabel={t('onboarding.v2.notify.addA11y')}
        style={[styles.chip, styles.add, { borderColor: colors.line }]}
        testID="onboarding-hour-add"
      >
        <Text
          style={[styles.chipText, { color: colors.ink2 }]}
        >{`+ ${t('onboarding.v2.notify.add')}`}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexWrap: 'wrap', gap: 10 },
  chip: { minHeight: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center' },
  chipBody: { minHeight: 44, justifyContent: 'center', paddingStart: 16, paddingEnd: 6 },
  remove: { width: 40, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  add: { justifyContent: 'center', paddingHorizontal: 16 },
  chipText: { fontSize: 17, lineHeight: 26 },
});
