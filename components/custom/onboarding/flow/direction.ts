// Right to left during onboarding itself (decision 12). The native layout direction is fixed at JS
// start, and the restart that flips it waits for the Feed, so a reader who picks Arabic on the
// language screen walks onboarding in a left-to-right layout. The parts flip themselves instead:
// rows reverse, text aligns and writes right to left, and arrows and chevrons point the other way.
import { useMemo } from 'react';
import { I18nManager, type TextStyle } from 'react-native';

import { needsRtlRestart } from '@/lib/i18n';
import { useAppLanguage } from '@/lib/stores/app-language-store';

export interface OnboardingDirection {
    /** The chosen language reads right to left. */
    rtl: boolean;
    /** The running layout does not match it, so parts mirror themselves. */
    flip: boolean;
    row: 'row' | 'row-reverse';
    /** Natural alignment when the layout already matches. */
    text: Pick<TextStyle, 'writingDirection' | 'textAlign'>;
    /** Multiply a horizontal icon's scaleX or a translateX by this. */
    mirror: 1 | -1;
}

export function directionFor(language: string, layoutRtl: boolean): OnboardingDirection {
    const flip = needsRtlRestart(language);
    const rtl = flip ? !layoutRtl : layoutRtl;
    return {
        rtl,
        flip,
        row: flip ? 'row-reverse' : 'row',
        // shortcut: a flip from a right-to-left layout back to English aligns 'left', which a
        // swapped RTL layout may draw on the right; only a reader who started in Arabic and
        // switched back mid-first-launch sees it, until the end-of-onboarding restart.
        text: flip ? { writingDirection: rtl ? 'rtl' : 'ltr', textAlign: rtl ? 'right' : 'left' } : {},
        mirror: rtl ? -1 : 1,
    };
}

export function useOnboardingDirection(): OnboardingDirection {
    const language = useAppLanguage();
    return useMemo(() => directionFor(language, I18nManager.isRTL), [language]);
}
