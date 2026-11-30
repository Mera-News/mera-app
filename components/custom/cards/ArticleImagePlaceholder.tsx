import MeraLogo from '@/components/custom/MeraLogo';
import { useColors } from '@/lib/theme/tokens';
import React from 'react';
import { View } from 'react-native';

/**
 * The shared "no image" fallback for every article card surface: a flat
 * `surface` fill with a `line`-coloured Mera monogram. Deliberately not
 * photographic, so it reads as "no picture". Fills its parent absolutely; the
 * parent owns sizing. Decorative, hidden from the accessibility tree.
 * `animated={false}`: it renders once per row in long lists.
 */

export interface ArticleImagePlaceholderProps {
  /** MeraLogo glyph size in dp. Default 40. */
  size?: number;
}

const ArticleImagePlaceholderImpl: React.FC<ArticleImagePlaceholderProps> = ({ size = 40 }) => {
  const c = useColors();
  return (
    <View
      className="absolute inset-0 w-full h-full items-center justify-center overflow-hidden"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View
        testID="placeholder-ground"
        pointerEvents="none"
        className="absolute inset-0 w-full h-full"
        style={{ backgroundColor: c.surface }}
      />
      <MeraLogo size={size} animated={false} color={c.line} />
    </View>
  );
};

export const ArticleImagePlaceholder = React.memo(ArticleImagePlaceholderImpl);

export default ArticleImagePlaceholder;
