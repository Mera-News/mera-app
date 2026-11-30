import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useColors } from '@/lib/theme/tokens';
import { WEIGHT_BUCKETS, type WeightBucket } from './location-display';

interface Props {
  readonly value: WeightBucket;
  readonly onChange: (bucket: WeightBucket) => void;
  /** Compact variant for inline list rows. */
  readonly compact?: boolean;
}

/**
 * 3-step segmented control (Low / Medium / High) — the weight control for both
 * the add-flow and the list rows. Each tap is a discrete commit (weight edits
 * are change-logged on selection, never continuously).
 */
const WeightSegments: React.FC<Props> = ({ value, onChange, compact = false }) => {
  const { t } = useTranslation();
  const colors = useColors();
  const pad = compact ? 'py-1' : 'py-2';
  const textSize = compact ? 'text-xs' : 'text-sm';
  return (
    <View className="flex-row rounded-full border border-line overflow-hidden">
      {WEIGHT_BUCKETS.map((b, i) => {
        const selected = b.bucket === value;
        return (
          <Pressable
            key={b.bucket}
            onPress={() => onChange(b.bucket)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={t(`locations.weight.${b.bucket}` as never)}
            className={`flex-1 items-center ${pad} ${i > 0 ? 'border-l border-line' : ''}`}
            style={{ backgroundColor: selected ? colors.accent : 'transparent' }}
          >
            <Text
              className={`${textSize} ${selected ? 'font-semibold' : ''}`}
              style={{ color: selected ? colors.onAccent : colors.ink }}
            >
              {t(`locations.weight.${b.bucket}` as never)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};

export default WeightSegments;
