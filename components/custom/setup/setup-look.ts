// Setup's three light colours and its glows (owner). A glow never moves its shadow: the view's opacity does.
import { SCAN_BLUE } from '@/components/custom/browser/PageScan';
import type { SetupLevel } from '@/lib/setup/setup-store';
import { tint, useColors, useThemeMode } from '@/lib/theme/tokens';

/** Blue points; green: something was added; crimson: "are you sure". */
export type SetupTone = 'blue' | 'green' | 'crimson';
export type GlowKind = SetupLevel | 'asking' | 'said' | 'still';

/** Each shadow: blur, spread, opacity on dark. */
const GLOWS: Record<GlowKind, readonly (readonly [number, number, number])[]> = {
    next: [[6, 2, 0.9], [28, 8, 0.6]],
    marked: [[10, 1, 0.32]],
    quiet: [[8, 0, 0.22]],
    asking: [[4, 1, 0.5], [14, 2, 0.18]],
    said: [[5, 1, 0.6], [18, 3, 0.35]],
    still: [[14, 3, 0.45]],
};

export function useSetupLook() {
    const colors = useColors();
    const light = useThemeMode() === 'light';
    const ink: Record<SetupTone, string> = { blue: light ? colors.info : SCAN_BLUE, green: colors.positive, crimson: colors.accentMark };
    const glow = (kind: GlowKind, tone: SetupTone = 'blue'): string =>
        GLOWS[kind].map(([blur, spread, alpha]) => `0 0 ${blur}px ${spread}px ${tint(ink[tone], light ? alpha * 0.9 : alpha)}`).join(', ');
    return { ink, glow };
}
