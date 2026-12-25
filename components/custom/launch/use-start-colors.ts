import { useState } from 'react';

import { isStartScreen } from '@/lib/splash-hold';
import { COLORS, useColors } from '@/lib/theme/tokens';

/**
 * A launch logo screen's colours: always dark while the app starts (owner), the reader's theme later
 * (the gate after a sign-in). Read once: a gate fading out into the app must not turn light on the way.
 */
export function useStartColors(): ReturnType<typeof useColors> {
  const [start] = useState(isStartScreen);
  const colors = useColors();
  return start ? COLORS.dark : colors;
}
