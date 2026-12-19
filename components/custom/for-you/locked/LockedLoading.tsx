// While Mera AI access is still unknown (nothing has answered): a quiet spinner, never the lock.
import React from 'react';
import { ActivityIndicator, View } from 'react-native';

import { useColors } from '@/lib/theme/tokens';

export default function LockedLoading() {
  const colors = useColors();
  return (
    <View testID="feed-locked-loading" style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator color={colors.ink2} />
    </View>
  );
}
