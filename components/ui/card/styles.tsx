import { tva, isWeb } from '@gluestack-ui/utils/nativewind-utils';
const baseStyle = isWeb ? 'flex flex-col relative z-0' : '';

// One radius for every size. Gluestack coupled radius to padding (4 / 6 / 12px),
// which made a large card a different SHAPE from a small one; the app's surfaces
// are all 16px, so a card now reads as the same family whatever its size. Size
// keeps its padding, which is what it is actually for.
export const cardStyle = tva({
  base: baseStyle,
  variants: {
    size: {
      sm: 'p-3 rounded-2xl',
      md: 'p-4 rounded-2xl',
      lg: 'p-6 rounded-2xl',
    },
    variant: {
      // Flat fills: `elevated` is the surface, `outline` a line edge.
      elevated: 'bg-surface',
      outline: 'border border-line',
      ghost: 'rounded-none',
      filled: 'bg-surface',
    },
  },
});
