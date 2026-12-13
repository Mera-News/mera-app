// The top bar's drawer (owner): full width, it slides down from behind the bar (its top tucked under
// the bar's rounded corners), over the page dimmed at 30%. Tapping outside closes it. Lite and Reduce
// Motion fade instead. The ••• menu, the language list and the info card all use it.

import { SHEET } from '@/components/custom/cards/sheet-metrics';
import { Appear } from '@/components/ui/appear';
import { appearIn, appearOut } from '@/components/ui/appear/presets';
import { useMotionAllowed } from '@/lib/motion-gate';
import { Text } from '@/components/ui/text';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, SlideInUp, SlideOutUp } from 'react-native-reanimated';

interface RowProps {
  testID: string;
  label: string;
  icon?: keyof typeof MaterialIcons.glyphMap;
  /** A radio row: filled when selected. */
  selected?: boolean;
  radio?: boolean;
  /** A quiet word beside the label. */
  detail?: string;
  accessibilityLabel?: string;
  trailingIcon?: keyof typeof MaterialIcons.glyphMap;
  onPress: () => void;
  chevron?: boolean;
  destructive?: boolean;
}

const PanelRowBase: React.FC<RowProps> = ({ testID, label, icon, selected, radio, detail, accessibilityLabel, trailingIcon, onPress, chevron, destructive }) => {
  const colors = useColors();
  const ink = destructive ? colors.negative : colors.ink;
  return (
    <Pressable
      testID={testID}
      accessibilityRole={radio ? 'radio' : 'button'}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={radio ? { selected: !!selected } : undefined}
      onPress={onPress}
      style={{
        minHeight: SHEET.controlHeight,
        flexDirection: 'row',
        alignItems: 'center',
        gap: SHEET.rowIconGap,
        paddingHorizontal: SHEET.rowInset,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.line,
      }}
    >
      {radio ? <MaterialIcons name={selected ? 'radio-button-checked' : 'radio-button-unchecked'} size={SHEET.iconSize} color={selected ? colors.ink : colors.ink3} /> : null}
      {icon ? <MaterialIcons name={icon} size={SHEET.iconSize} color={ink} /> : null}
      <Text style={[SHEET.label, { flex: 1, color: ink }]}>{label}</Text>
      {detail ? <Text style={[SHEET.caption, { color: colors.ink3, flexShrink: 1 }]} numberOfLines={1}>{detail}</Text> : null}
      {trailingIcon ? <MaterialIcons name={trailingIcon} size={SHEET.iconSize} color={colors.ink3} /> : null}
      {chevron ? <MaterialIcons name="chevron-right" size={SHEET.iconSize} color={colors.ink3} /> : null}
    </Pressable>
  );
};

export const PanelRow = React.memo(PanelRowBase);

export interface BrowserPanelProps {
  open: boolean;
  /** Distance from the screen top to the bottom of the bar. */
  top: number;
  onClose: () => void;
  closeLabel: string;
  testID: string;
  children: React.ReactNode;
}

/** The bar's and the drawer's bottom corner radius (owner). */
export const BAR_RADIUS = 20;
/** How far the drawer's top tucks under the bar's rounded bottom corners. */
const PANEL_TUCK = BAR_RADIUS;
const IN_MS = 300;
const OUT_MS = 200;

export const BrowserPanel: React.FC<BrowserPanelProps> = ({ open, top, onClose, closeLabel, testID, children }) => {
  const colors = useColors();
  const { height } = useWindowDimensions();
  const moves = useMotionAllowed();
  // Slides down from behind the bar (the bar is drawn above this layer); Lite and Reduce Motion fade.
  const entering = moves ? SlideInUp.duration(IN_MS).easing(Easing.out(Easing.cubic)) : appearIn();
  const exiting = moves ? SlideOutUp.duration(OUT_MS).easing(Easing.in(Easing.cubic)) : appearOut();
  return (
    <View pointerEvents={open ? 'auto' : 'none'} style={{ position: 'absolute', top: top - PANEL_TUCK, left: 0, right: 0, bottom: 0, zIndex: 1, overflow: 'hidden' }}>
      <Appear show={open} style={StyleSheet.absoluteFill}>
        <Pressable testID={`${testID}-scrim`} accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.3)' }]} />
      </Appear>
      {/* Its own wrapper: a modal view hides its siblings from screen readers, and the scrim's Dismiss must stay reachable. */}
      <View pointerEvents="box-none">
      {open ? (
        <Animated.View
          testID={testID}
          accessibilityViewIsModal
          entering={entering}
          exiting={exiting}
          style={{
            maxHeight: height * 0.6,
            paddingTop: PANEL_TUCK,
            backgroundColor: colors.surfaceRaised,
            borderBottomLeftRadius: BAR_RADIUS,
            borderBottomRightRadius: BAR_RADIUS,
            overflow: 'hidden',
          }}
        >
          <ScrollView bounces={false}>{children}</ScrollView>
        </Animated.View>
      ) : null}
      </View>
    </View>
  );
};
