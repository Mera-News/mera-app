import { useColors } from '@/lib/theme/tokens';
import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

interface SectionGradientPanelProps {
  /** Fact id; keys the testID. */
  factId: string;
  /** Corner radius of the panel. 0 for edge-to-edge chrome. Default 12. */
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/** A rounded surface-filled panel. The name stays; the gradient is gone. */
const SectionGradientPanelImpl: React.FC<SectionGradientPanelProps> = ({
  factId,
  borderRadius = 12,
  style,
  children,
}) => {
  const c = useColors();
  return (
    <View
      testID={`dashboard-section-${factId}`}
      style={[{ borderRadius, overflow: 'hidden', backgroundColor: c.surface }, style]}
    >
      {children}
    </View>
  );
};

const SectionGradientPanel = React.memo(SectionGradientPanelImpl);
SectionGradientPanel.displayName = 'SectionGradientPanel';

export default SectionGradientPanel;
