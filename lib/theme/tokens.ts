// The app's colours, by meaning, for both themes. One place, so the light
// theme (navx2 P12) swaps every consumer at once.
//
// Components read `useColors()`; module-level StyleSheets use `themedStyles`;
// code outside React (a toast built with createElement) reads `currentColors()`
// at render time.
//
// Literal white and black are NOT tokens: text on the crimson emergency chip
// (white in both themes), logos and photo scrims stay literal.

import { THEME_SWITCH_LIVE, useThemeStore } from './theme-store';

export { tint } from '@/lib/algorithms/tint';

export type ThemeMode = 'dark' | 'light';

export interface ThemeColors {
    /** The page behind everything. */
    base: string;
    /** A card or row lifted off the base. */
    surface: string;
    /** A surface on a surface (a pressed row, a nested card). */
    surfaceRaised: string;
    /** Hairlines and card edges. */
    line: string;
    /** Primary text. */
    ink: string;
    /** Body text and secondary labels. */
    ink2: string;
    /** Captions, timestamps, placeholders. */
    ink3: string;
    /** The fill of the one tappable thing: the ink button (not the signal colour). */
    accent: string;
    /** Text and icons ON the accent fill (the page colour). */
    onAccent: string;
    /** Emphasised text. Ink, never crimson: crimson fails 4.5:1 as text. */
    accentText: string;
    /** The signal colour, crimson, as a MARK only: dots, rules, the progress
     *  edge, the caret, the emergency chip's fill (3:1 on every ground). */
    accentMark: string;
    positive: string;
    negative: string;
    /** An option that is not picked; the ? glyph. */
    muted: string;
    /** A segmented track's fill and border. */
    trackFill: string;
    trackBorder: string;
    /** The ring round a ? button. */
    helpRing: string;
    /** The dim behind a sheet or dialog. */
    scrim: string;
    /** The dim over a page shown only to be looked at (setup's "lives here" pages). */
    pageDim: string;
    /** A sheet's or dialog's fill. */
    modalBase: string;
    /** A floating panel: toasts, notices and menus (FinalInbox). */
    panel: string;
    panelBorder: string;
    /** Night hours on the notification strip (FinalSettings). */
    night: string;
    /** Kept for old readers: the opaque surface (there is no glass). */
    glass: string;
    /** The outlined button's 1px edge (Modals board `.sec`). */
    edge: string;
    /** Amber for "needs attention" (the daily limit). */
    warning: string;
    /** Blue for information. */
    info: string;
    /** `info` deepened for a small glyph that must read through a dim (the
     *  download notice's inline ↓ under iOS's sheet: >= 3:1 after a 40% dim). */
    infoStrong: string;
    /** Mera at work (the fact card's bar, the Feed's progress line, the translation sweep):
     *  one blue in both themes, 4.5:1 on the dark surface and 3.1:1 on the light one. */
    work: string;
    /** A header over scrolling content: the opaque page colour. */
    chrome: string;
    /** The Feed and Explore tab headers' fill: the opaque page colour. */
    headerFill: string;
}

export const COLORS: Record<ThemeMode, ThemeColors> = {
    // Flat and opaque: no gradients or glass behind anything, so no token is
    // translucent. One signal colour, crimson, used only as a MARK (dots,
    // rules, the progress edge, the emergency chip's fill), never as text:
    // it reads 3.3:1 on the dark surface. The "accent" fill is the ink button.
    // Status colours (positive, warning, info, negative) are their own palette,
    // text-safe on base and surface; a status is never drawn in crimson,
    // but for setup's card at "are you sure" (owner).
    dark: {
        // VS Code Dark Modern (owner): the editor's #1F1F1F ground, widgets and inputs lighter than it,
        // #CCCCCC text with #9D9D9D descriptions, #3C3C3C input borders.
        base: '#1F1F1F',
        surface: '#262626',
        surfaceRaised: '#313131',
        line: '#3C3C3C',
        ink: '#CCCCCC',
        ink2: '#9D9D9D',
        ink3: '#909090',
        accent: '#CCCCCC',
        onAccent: '#1F1F1F',
        accentText: '#CCCCCC',
        accentMark: '#D93A3A',
        positive: '#4FB477',
        negative: '#F0706A',
        muted: '#9D9D9D',
        trackFill: '#262626',
        trackBorder: '#3C3C3C',
        helpRing: '#909090',
        scrim: 'rgba(0,0,0,0.45)',
        pageDim: 'rgba(0,0,0,0.6)',
        modalBase: '#1F1F1F',
        panel: '#262626',
        panelBorder: '#3C3C3C',
        night: 'rgba(120,140,200,0.35)',
        glass: '#262626',
        edge: '#3C3C3C',
        warning: '#E3A33B',
        info: '#4DAAFC',
        infoStrong: '#4DAAFC',
        work: '#2F8BFF',
        chrome: '#1F1F1F',
        headerFill: '#1F1F1F',
    },
    // Contrast gates: 4.5:1 text on base and surface (warning on base is the
    // lowest, 4.67:1), 3:1 marks (crimson 3.93:1 on base).
    // Visual Studio Light (owner): a toned ground, panels lighter than it (as
    // VS tool windows), white for a surface on a surface.
    light: {
        base: '#EEEEF2',
        surface: '#F7F7F9',
        surfaceRaised: '#FFFFFF',
        line: '#D6D6DC',
        ink: '#1E1E1E',
        ink2: '#424242',
        ink3: '#5F5F66',
        accent: '#1E1E1E',
        onAccent: '#F7F7F9',
        accentText: '#1E1E1E',
        accentMark: '#D93A3A',
        positive: '#276B44',
        negative: '#B42828',
        muted: '#424242',
        trackFill: '#F7F7F9',
        trackBorder: '#D6D6DC',
        helpRing: '#5F5F66',
        scrim: 'rgba(0,0,0,0.45)',
        pageDim: 'rgba(0,0,0,0.45)',
        modalBase: '#EEEEF2',
        panel: '#F7F7F9',
        panelBorder: '#D6D6DC',
        night: 'rgba(120,140,200,0.35)',
        glass: '#F7F7F9',
        edge: '#D6D6DC',
        warning: '#8F610C',
        info: '#2F6AB0',
        infoStrong: '#245A99',
        work: '#2F8BFF',
        chrome: '#EEEEF2',
        headerFill: '#EEEEF2',
    },
};

/** The current theme (lib/theme/theme-store.ts); dark whenever the switch is off. */
export function useThemeMode(): ThemeMode {
    const mode = useThemeStore((st) => st.mode);
    return THEME_SWITCH_LIVE ? mode : 'dark';
}

/**
 * The semantic colours as CSS variables, for the Tailwind classes
 * (`bg-surface`, `text-ink`, `border-line`...) through the root provider. Full
 * colour strings, so these classes take no `/alpha` modifier. Literal white and
 * black are not here: text on the accent and logos stay literal.
 */
export function themeCssVars(mode: ThemeMode): Record<string, string> {
    const c = COLORS[mode];
    return {
        '--color-page': c.base,
        '--color-surface': c.surface,
        '--color-surface-raised': c.surfaceRaised,
        '--color-line': c.line,
        '--color-ink': c.ink,
        '--color-ink-2': c.ink2,
        '--color-ink-3': c.ink3,
        '--color-accent': c.accent,
        '--color-on-accent': c.onAccent,
        '--color-accent-text': c.accentText,
        '--color-accent-mark': c.accentMark,
        '--color-positive': c.positive,
        '--color-negative': c.negative,
        '--color-muted': c.muted,
        '--color-panel': c.panel,
        '--color-panel-border': c.panelBorder,
        '--color-edge': c.edge,
        '--color-chrome': c.chrome,
        '--color-warning': c.warning,
        '--color-info': c.info,
    };
}

/**
 * A StyleSheet per theme, for module-level styles that carry colour (a module
 * StyleSheet cannot call a hook). Built once per theme and cached:
 *
 *   const useStyles = themedStyles((c, mode) => StyleSheet.create({ title: { color: c.ink } }));
 *   // in the component:
 *   const styles = useStyles();
 *
 * `mode` is there for the rare value that differs by more than its token.
 */
export function themedStyles<T>(factory: (c: ThemeColors, mode: ThemeMode) => T): () => T {
    const cache: Partial<Record<ThemeMode, T>> = {};
    return function useThemedStyles(): T {
        const mode = useThemeMode();
        return (cache[mode] ??= factory(COLORS[mode], mode));
    };
}

/** The current theme's colours. */
export function useColors(): ThemeColors {
    return COLORS[useThemeMode()];
}

/** The current theme's colours outside a hook, for an element built with
 *  createElement in a render callback (the toast manager). Read it at render
 *  time, never at module scope. */
export function currentColors(): ThemeColors {
    return COLORS[THEME_SWITCH_LIVE ? useThemeStore.getState().mode : 'dark'];
}
