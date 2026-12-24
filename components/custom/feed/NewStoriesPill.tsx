// "N new stories" over the Feed while picks are held. One tap runs the Feed's own refresh.
// The wrapper is box-none, so only the pill takes touches and nothing on screen moves.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, Text, View } from 'react-native';
import { Appear } from '@/components/ui/appear';
import { useColors } from '@/lib/theme/tokens';

interface Props {
  count: number;
  onPress: () => void;
  /** Distance from the top of the Feed: under the tab header, and under the Feed bar while that shows. */
  top: number;
}

export default function NewStoriesPill({ count, onPress, top }: Props): React.ReactElement {
  const { t } = useTranslation();
  const c = useColors();
  // The label keeps its last count while the pill fades out.
  const shown = useRef(count);
  if (count > 0) shown.current = count;
  const n = shown.current;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top, left: 0, right: 0, alignItems: 'center' }}>
      <Appear show={count > 0}>
        <Pressable
          testID="feed-new-stories-pill"
          accessibilityRole="button"
          accessibilityLabel={t('feed.newStoriesPillA11y', { count: n })}
          onPress={onPress}
          style={{ minHeight: 44, justifyContent: 'center' }}
        >
          <View
            style={{
              // minHeight, not height: the label grows with the system text size.
              minHeight: 36,
              paddingVertical: 8,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 14,
              borderRadius: 999,
              backgroundColor: c.accent,
            }}
          >
            <MaterialIcons name="arrow-upward" size={16} color={c.onAccent} />
            <Text style={{ color: c.onAccent, fontSize: 14, lineHeight: 20, fontWeight: '600' }}>
              {t('feed.newStoriesPill', { count: n })}
            </Text>
          </View>
        </Pressable>
      </Appear>
    </View>
  );
}
