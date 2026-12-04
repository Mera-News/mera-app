// The top bar's expanding panel: attached under the bar, over the page, with the page dimmed
// behind it. Tapping outside closes it. It fades in with a small rise; on Lite phones, fade only.

import { SHEET } from '@/components/custom/cards/sheet-metrics';
import { Appear } from '@/components/ui/appear';
import { Text } from '@/components/ui/text';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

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

export const BrowserPanel: React.FC<BrowserPanelProps> = ({ open, top, onClose, closeLabel, testID, children }) => {
  const colors = useColors();
  const { height } = useWindowDimensions();
  return (
    <View pointerEvents={open ? 'auto' : 'none'} style={{ position: 'absolute', top, left: 0, right: 0, bottom: 0 }}>
      <Appear show={open} rise={0} style={StyleSheet.absoluteFill}>
        <Pressable testID={`${testID}-scrim`} accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.45)' }]} />
      </Appear>
      <Appear show={open} rise={8}>
        <View
          testID={testID}
          accessibilityViewIsModal={open}
          style={{
            maxHeight: height * 0.6,
            backgroundColor: colors.surface,
            borderBottomLeftRadius: SHEET.radius,
            borderBottomRightRadius: SHEET.radius,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderColor: colors.line,
            overflow: 'hidden',
          }}
        >
          <ScrollView bounces={false}>{children}</ScrollView>
        </View>
      </Appear>
    </View>
  );
};
