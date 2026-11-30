// The backing of the Feed and Explore tab headers: a flat base fill over the
// header block, status bar included. It slides away with the header. No hairline.

import { useColors } from '@/lib/theme/tokens';
import React from 'react';
import { StyleSheet, View } from 'react-native';

const HeaderGlass: React.FC = () => {
  const colors = useColors();
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.base }]}
      testID="tab-header-glass"
    />
  );
};

export default HeaderGlass;
