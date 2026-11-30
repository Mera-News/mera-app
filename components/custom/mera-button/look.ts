// The Mera button's two looks (Settings > Display > Mera button). Light is a
// white disc with a dark mark, Dark a dark disc with a light mark: exactly the
// pairs the button wore in the dark and the light theme before it was a choice.
// With no choice stored the look follows the theme, so nobody's button changes
// until they pick.

import { COLORS, useThemeMode, type ThemeMode } from '@/lib/theme/tokens';
import { useDisplayPrefsStore, type MeraButtonLook } from '@/lib/stores/display-prefs-store';

/** The look the button shows: the reader's choice, else the theme's own. */
export function resolveMeraButtonLook(choice: MeraButtonLook | null, theme: ThemeMode): MeraButtonLook {
    return choice ?? (theme === 'dark' ? 'light' : 'dark');
}

/** Disc and mark colours for a look (the mark reads as a cut-out). */
export function meraButtonColors(look: MeraButtonLook): { disc: string; mark: string } {
    const pair = COLORS[look === 'light' ? 'dark' : 'light'];
    return { disc: pair.ink, mark: pair.base };
}

/** True when the disc is the same tone as the page ground (light disc on light, dark on dark). */
export function discMatchesGround(look: MeraButtonLook, theme: ThemeMode): boolean {
    return look === theme;
}

// A black shadow cannot show on the dark ground, so a dark disc there gets a hairline instead.
const circleLifted = {
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
} as const;

/** The disc's edge: nothing when it contrasts with the page, a hairline or a soft lift when it matches. */
export function meraButtonEdge(look: MeraButtonLook, theme: ThemeMode, lineColor: string) {
    if (!discMatchesGround(look, theme)) return null;
    return theme === 'dark' ? { borderWidth: 1, borderColor: lineColor } : circleLifted;
}

export function useMeraButtonLook(): MeraButtonLook {
    const choice = useDisplayPrefsStore((s) => s.meraButtonLook);
    return resolveMeraButtonLook(choice, useThemeMode());
}
