import { Box } from '@/components/ui/box';
import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useColors } from '@/lib/theme/tokens';

/**
 * The app's shared surface primitives. They keep their glass-era names so call
 * sites stay untouched, but every one is now an opaque fill: `surface` with a
 * hairline `line` edge, or a flat `base` for chrome. No blur, no translucency.
 */

/** There is no Liquid Glass any more. */
export const GLASS_AVAILABLE = false;

/** The header fill for the current theme: a flat `base`, for both layers. */
export const useGlassHeader = () => {
  const { base } = useColors();
  return { tint: base, scrim: base };
};

/** Formerly an Android gradient under header glass; nothing to draw now. Kept so call sites still mount. */
export const GlassHeaderAndroidBackdrop: React.FC = () => null;

/** Hairline edge that gives a surface a defined boundary. */
export const GLASS_EDGE = 'border border-line';

/** Absolute-fill opaque `surface` fill. `tint` is accepted for old call sites and ignored. */
// A header passes its tint (the page colour, so headers carry no band); other
// plates default to the surface.
export const GlassPlate: React.FC<{ tint?: string; style?: StyleProp<ViewStyle> }> = ({ tint, style }) => {
  const { surface } = useColors();
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tint ?? surface }, style]} />;
};

/** The plate for chips and chrome-like pills: an opaque `surface` fill. */
export const TranslucentPlate: React.FC<{ style?: StyleProp<ViewStyle> }> = ({ style }) => (
  <View
    pointerEvents="none"
    style={[StyleSheet.absoluteFill, { backgroundColor: useColors().surface }, style]}
  />
);

/** The plate for CONTENT cards: the same opaque `surface` fill in both themes. */
export const ContentPlate: React.FC = () => <TranslucentPlate />;

export interface GlassPanelProps {
  /** Corner radius in points. Applied as a style, not a class. */
  radius?: number;
  /** Classes for the OUTER box. Must not include padding; put padding in `contentClassName`. */
  className?: string;
  /** Classes for the inner content box: padding and layout. */
  contentClassName?: string;
  /** @deprecated Ignored; kept so existing call sites compile. */
  fallbackClassName?: string;
  /** Draw the hairline edge. Default true. */
  edge?: boolean;
  /** @deprecated Ignored: the fill is the same opaque surface either way. */
  paper?: boolean;
  /** @deprecated Ignored. */
  tint?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children?: React.ReactNode;
}

/** A rounded opaque surface: settings rows, accordions, chips, small panels. */
export const GlassPanel: React.FC<GlassPanelProps> = ({
  radius = 12,
  className = '',
  contentClassName = '',
  edge = true,
  style,
  testID,
  children,
}) => (
  <Box
    testID={testID}
    className={[className, edge ? GLASS_EDGE : ''].filter(Boolean).join(' ')}
    style={[{ borderRadius: radius, overflow: 'hidden' }, style]}
  >
    <TranslucentPlate />
    <Box className={contentClassName}>{children}</Box>
  </Box>
);
