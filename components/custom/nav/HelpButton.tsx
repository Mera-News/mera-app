// The header's small ring buttons: a 24pt ring in a 44pt frame, a hidden
// visual under a childless labelled button. `HelpButton` is the ? that opens
// a page's explainer; `RingButton` with a glyph is the same control for Stories'
// search, and with `plus` Explore's add, which has no ring (owner).

import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useColors } from '@/lib/theme/tokens';

const RING = 24;
const HELP_FRAME = 44;
/** The add look: the glyph fills the ring's space, and the plus stands in a gap cut from it. */
const ADD_GLYPH = 27;
const PLUS = 13;
const PLUS_STROKE = 2.5;
/** The gap's width: round beside the round pin, square where a circle would leave crumbs of the newspaper's lines. */
const GAP = { round: 16.5, square: 19.5 } as const;

interface HelpButtonProps {
  readonly onPress: () => void;
  /** Spoken name, e.g. "About Saved". */
  readonly label: string;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

export interface RingButtonProps extends HelpButtonProps {
  /** A glyph in the ring; absent: the ?. */
  readonly icon?: React.ComponentProps<typeof MaterialIcons>['name'];
  /** Adds what the glyph shows: no ring, a larger glyph with a plus at its lower end corner, in a gap of this shape. */
  readonly plus?: keyof typeof GAP;
}

const HelpButton: React.FC<HelpButtonProps> = (props) => <RingButton {...props} />;

export const RingButton: React.FC<RingButtonProps> = ({ onPress, label, icon, plus, style, testID }) => {
  const colors = useColors();
  return (
    <View style={[styles.frame, style]} testID={testID ? `${testID}-frame` : undefined}>
      <View
        pointerEvents="none"
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={plus ? styles.add : [styles.ring, { borderColor: colors.helpRing }]}
      >
        {icon ? (
          <MaterialIcons name={icon} size={plus ? ADD_GLYPH : 15} color={plus ? colors.ink : colors.muted} />
        ) : (
          // locked: the ring is a fixed 24pt, so the glyph must not grow with system text.
          <Text scaleTier="locked" style={[styles.q, { color: colors.muted }]}>?</Text>
        )}
        {plus ? (
          <View style={styles.plusAt} testID={testID ? `${testID}-plus` : undefined}>
            <View style={[styles.plus, { width: GAP[plus], height: GAP[plus], borderRadius: plus === 'round' ? GAP.round / 2 : 0, backgroundColor: colors.base }]}>
              <View style={[styles.bar, { width: PLUS, height: PLUS_STROKE, backgroundColor: colors.ink }]} />
              <View style={[styles.bar, { width: PLUS_STROKE, height: PLUS, backgroundColor: colors.ink }]} />
            </View>
          </View>
        ) : null}
      </View>
      <Pressable
        onPress={onPress}
        style={StyleSheet.absoluteFill}
        accessibilityRole="button"
        accessibilityLabel={label}
        testID={testID}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  frame: { width: HELP_FRAME, height: HELP_FRAME, alignItems: 'center', justifyContent: 'center' },
  ring: {
    width: RING,
    height: RING,
    borderRadius: RING / 2,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  add: { width: HELP_FRAME, height: HELP_FRAME, paddingStart: 6, alignItems: 'flex-start', justifyContent: 'center' },
  // On the page colour, so the glyph breaks off around it.
  plus: { alignItems: 'center', justifyContent: 'center' },
  // Centred on the drawing's plus, 30 pt into the frame each way.
  plusAt: { position: 'absolute', top: 16, start: 16, width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  bar: { position: 'absolute', borderRadius: PLUS_STROKE / 2 },
  q: { fontSize: 13, lineHeight: 18, fontWeight: '700' },
});

export default HelpButton;
