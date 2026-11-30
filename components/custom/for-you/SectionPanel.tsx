import { useColors } from '@/lib/theme/tokens';
import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

interface SectionPanelProps {
  /** Fact id; keys the testID. */
  factId: string;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/** A rounded surface panel with a hairline: one Sectioned-view section, or its next-section footer. */
const SectionPanel: React.FC<SectionPanelProps> = ({ factId, style, children }) => {
  const c = useColors();
  return (
    <View
      testID={`dashboard-section-${factId}`}
      style={[{ borderRadius: 12, overflow: 'hidden', backgroundColor: c.surface, borderWidth: 1, borderColor: c.line }, style]}
    >
      {children}
    </View>
  );
};

export default React.memo(SectionPanel);
