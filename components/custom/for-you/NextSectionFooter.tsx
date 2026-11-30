// The fact page's closing row (FinalFeed #7): the way to the NEXT interest,
// drawn in that section's own gradient so it reads as the next section
// arriving, or "Go to Feed" on the last one (its caller passes
// `openSectionedFeed` from feed/feed-view-prefs). Props only: the fact page
// (You area) imports it.
//
// ## Contrast is guaranteed by construction, not by luck of the hue
//
// A section's pastel sits at 0.30 over whatever is behind it, and behind this
// row is the animated backdrop, which can be bright. So the panel carries the
// over-content dark base FIRST and the gradient on top, and every line of text
// is white. `next-section-footer.test.ts` checks all 360 hues over a white
// backdrop and requires 4.5:1.
//
// The morph from footer into header is deferred; this row plus the screen's
// crossfade is the shipped version.
//
// Both rows are a hidden visual with a CHILDLESS labelled button laid over it:
// a glyph inside a button surfaced on iOS as its own StaticText (captured).

import SectionPanel from '@/components/custom/for-you/SectionPanel';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { HStack } from '@/components/ui/hstack';
import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useColors } from '@/lib/theme/tokens';

const HIDDEN = {
  accessible: false,
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;

export type NextSectionFooterProps =
  | {
      readonly kind: 'next';
      readonly factId: string;
      readonly title: string;
      /** Ignored: the board shows no count. Kept optional until the fact
       *  page stops passing it; delete with that caller's argument. */
      readonly count?: number;
      /** Headline section titles are app copy; fact titles are user data and
       *  go through the translator. */
      readonly translateTitle: boolean;
      readonly onPress: () => void;
    }
  | { readonly kind: 'back'; readonly onPress: () => void };

const NextSectionFooter: React.FC<NextSectionFooterProps> = (props) => {
  const { t } = useTranslation();
  // Before the branch, so hook order never changes.
  const colors = useColors();
  const [titleFailed, setTitleFailed] = useState(false);

  if (props.kind === 'back') {
    return (
      <View className="items-center py-6 px-4">
        <HStack className="items-center" space="xs" pointerEvents="none" {...HIDDEN}>
          <MaterialIcons name="arrow-back" size={18} color={colors.ink} {...HIDDEN} />
          <Text size="md" className="font-semibold" style={{ color: colors.ink }}>
            {t('trackedStories.emptyCta')}
          </Text>
        </HStack>
        <Pressable
          testID="fact-feed-back-to-interests"
          onPress={props.onPress}
          accessibilityRole="button"
          accessibilityLabel={t('trackedStories.emptyCta')}
          style={StyleSheet.absoluteFill}
        />
      </View>
    );
  }

  const { factId, title, translateTitle, onPress } = props;
  const label = `${t('forYou.nextSection', { title })}${translateTitle && titleFailed ? `, ${t('feed.translationFailed')}` : ''}`;
  return (
    <View className="mx-1 mt-4 mb-2">
      <View pointerEvents="none" {...HIDDEN}>
        <SectionPanel factId={factId}>
          <HStack className="items-center px-4 py-4" space="md">
            <VStack className="flex-1 min-w-0">
              <Text size="xs" className="font-semibold" style={{ color: colors.ink }}>
                {t('forYou.nextSection', { title: '' }).trim()}
              </Text>
              {translateTitle ? (
                <TranslatableDynamic
                  text={title}
                  as="text"
                  size="lg"
                  bold
                  numberOfLines={2}
                  style={{ color: colors.ink }}
                  failedGlyph="decorative"
                  onDisplayChange={(d) => setTitleFailed(d.translationFailed)}
                />
              ) : (
                <Text size="lg" bold numberOfLines={2} style={{ color: colors.ink }}>
                  {title}
                </Text>
              )}
            </VStack>
            <MaterialIcons name="arrow-forward" size={22} color={colors.ink} {...HIDDEN} />
          </HStack>
        </SectionPanel>
      </View>
      <Pressable
        testID="fact-feed-next"
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
};

export default NextSectionFooter;
