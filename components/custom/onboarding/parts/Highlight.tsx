// The marker pen behind a heading's subject: the crimson mark at 38 percent, ink text, nothing else.
// A nested Text, so the subject wraps inline with the sentence around it.
import React from 'react';
import { Text } from 'react-native';

import { useColors } from '@/lib/theme/tokens';

const ALPHA = 0.38;

/** "#RRGGBB" at an alpha, derived from the token so a palette change moves the highlighter too. */
function withAlpha(hex: string, alpha: number): string {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export default function Highlight({ children }: { children: React.ReactNode }) {
    const colors = useColors();
    return <Text style={{ backgroundColor: withAlpha(colors.accentMark, ALPHA), color: colors.ink }}>{children}</Text>;
}
