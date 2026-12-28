// ONE empty-state layout for the Library pages (Saved, Checks, Visited, Stats)
// and Stories (F22). There were four
// layouts on one screen: different icon sizes and greys, a title on one and
// not the others, and a stray button on another.
//
// Colour comes from the theme tokens (useColors), in `style`.
//
// A page whose board names a tutorial hero (FinalMotion "Empty pages": Stories,
// the Feed, Sources, Facts) passes `animationId` and the hero loops above the
// message at 64pt instead of the icon. "Learn about..." is the one action
// style: a white outline pill.

import { Button, ButtonText } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import LoopScene from '@/components/custom/for-you/LoopScene';
import { navigateToPage } from '@/components/custom/nav/navigate-to-page';
import { animationSourceFor } from '@/components/custom/tutorials/animation-registry';
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { View } from 'react-native';
import MeraLogo from '@/components/custom/MeraLogo';
import { useTranslation } from 'react-i18next';
import { useColors } from '@/lib/theme/tokens';

const HERO_SIZE = 64;

interface ForYouEmptyStateProps {
  /** Drawn when there is no `animationId`. */
  readonly icon?: keyof typeof MaterialIcons.glyphMap;
  /** An outline glyph the icon font lacks (Fact checks' shield-check), drawn
   *  instead of `icon`. Its size and colour are the caller's. */
  readonly glyph?: React.ReactElement;
  /** A tutorial animation id (`tutorials/animation-registry`), looped above
   *  the message in place of the icon. */
  readonly animationId?: string;
  readonly title?: string;
  readonly body: string;
  readonly action?: { readonly label: string; readonly onPress: () => void; readonly testID: string };
  /** `compact` sits inside a section panel; the default fills a tab. */
  readonly compact?: boolean;
  readonly testID: string;
}

const ForYouEmptyState: React.FC<ForYouEmptyStateProps> = ({
  icon,
  glyph,
  animationId,
  title,
  body,
  action,
  compact = false,
  testID,
}) => {
  const c = useColors();
  return (
  <VStack
    testID={testID}
    className={compact ? 'items-center px-4 py-4' : 'items-center justify-center px-8 py-16'}
    space="sm"
  >
    {/* Decoration: hidden, or it surfaces as its own icon-font StaticText. */}
    {animationId ? (
      <LoopScene source={animationSourceFor(animationId)} size={HERO_SIZE} testID={`${testID}-hero`} />
    ) : glyph ? (
      <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {glyph}
      </View>
    ) : icon ? (
      <MaterialIcons name={icon} size={compact ? 28 : 48} color={c.ink2} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
    ) : null}
    {title ? (
      <Text size="lg" className="text-center font-semibold" style={{ color: c.ink }}>
        {title}
      </Text>
    ) : null}
    <Text size="sm" className="text-center" style={{ color: c.ink }}>
      {body}
    </Text>
    {action ? (
      <Button
        variant="outline"
        className="rounded-full mt-2 h-auto min-h-10 py-2"
        style={{ borderColor: c.ink }}
        onPress={action.onPress}
        testID={action.testID}
      >
        <ButtonText className="shrink text-center" style={{ color: c.ink }}>{action.label}</ButtonText>
      </Button>
    ) : null}
  </VStack>
  );
};

/**
 * The Feed with no facts and no places: why it is empty, and the one way on (owner: the example, the
 * shortcuts and the home chip made it unclear what was wrong). The examples are on Profile, where the button goes.
 */
export const FeedNoFacts: React.FC = () => {
  const { t } = useTranslation();
  const c = useColors();
  return (
    <VStack className="items-center px-8 py-16" space="lg" testID="feed-no-facts">
      <MeraLogo size={HERO_SIZE} color={c.ink2} animated={false} />
      <Text size="lg" className="text-center font-semibold" style={{ color: c.ink }} accessibilityRole="header">
        {t('feed.noProfile.line')}
      </Text>
      {/* The kit's fixed height would cut a long language's second line. */}
      <Button action="primary" onPress={() => navigateToPage('profile')} className="h-auto min-h-11 py-2" testID="feed-no-facts-create">
        <ButtonText className="text-center">{t('feed.noProfile.button')}</ButtonText>
      </Button>
    </VStack>
  );
};

export default ForYouEmptyState;
