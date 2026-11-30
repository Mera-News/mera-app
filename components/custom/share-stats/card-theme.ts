// card-theme — the ink the share images are drawn with.
//
// A share image is a fixed raster with its OWN background, picked on Preview
// (Dark or Light) whatever the app theme. So its colours never come from a
// theme class or the app tokens at render: every colour on an image comes from
// the palette in CardPaletteContext, through `useCardInk()`, and lands in the
// `style` prop beside the fontSize/lineHeight pair from `type()`. A class
// colour follows the app theme, not the image, and a class-name assertion
// cannot see what colour it resolves to (the dark ramp is an inversion:
// `text-typography-0` is near-black in dark), which is how the first card
// shipped its figures invisible.
//
// The scale is the house rule: ONE accent, everything else the palette's ink
// at reduced strength. The Library's Stats page cards (StatTile) draw with
// the app theme instead.

import React from 'react';
import type { TextStyle } from 'react-native';
import type { ThemeMode } from '@/lib/theme/tokens';

/** The single accent: crimson, for marks only, never text. Same in both palettes. */
const CARD_ACCENT = '#D93A3A';
const ACCENT_RGB = '217, 58, 58';

/**
 * The four levels of ink, brightest first, plus the non-text tones the charts
 * need. Anything on a card is one of these and there is no fifth: a new level
 * is a design decision, not a local tweak.
 *
 *  - `primary`   figures and anything that has to survive a screenshot crop
 *  - `secondary` labels that name a figure
 *  - `muted`     qualifiers, denominators, the privacy line
 *  - `accent`    exactly one idea per card, never body text
 *
 * TWO palettes (FinalLibrary #12, #13): the share image's Dark or Light
 * background, picked on Preview whatever the app theme, never stored. The
 * Library's own page cards draw with the app theme's palette instead.
 */
export interface CardPalette {
  readonly primary: string;
  readonly secondary: string;
  readonly muted: string;
  readonly accent: string;
  /** Proportion-bar bands after the accent, strongest first. */
  readonly steps: readonly [string, string, string];
  /** The ruled scale's rule. */
  readonly rule: string;
  /** Heat grid tones, level 0 (no reading) to 4. */
  readonly heat: readonly [string, string, string, string, string];
  /** The image's flat background. */
  readonly base: string;
}

export const CARD_PALETTES: Readonly<Record<'dark' | 'light', CardPalette>> = {
  dark: {
    primary: '#E8E8E8',
    secondary: '#B4B4B6',
    muted: '#8E8E92',
    accent: CARD_ACCENT,
    steps: ['rgba(232, 232, 232, 0.55)', 'rgba(232, 232, 232, 0.34)', 'rgba(232, 232, 232, 0.18)'],
    rule: '#3A3A3D',
    heat: ['#262628', `rgba(${ACCENT_RGB}, 0.30)`, `rgba(${ACCENT_RGB}, 0.52)`, `rgba(${ACCENT_RGB}, 0.76)`, CARD_ACCENT],
    base: '#1E1E1E',
  },
  light: {
    primary: '#1F1F1F',
    secondary: '#4D4D4D',
    muted: '#6E6E6E',
    accent: CARD_ACCENT,
    steps: ['rgba(31, 31, 31, 0.45)', 'rgba(31, 31, 31, 0.28)', 'rgba(31, 31, 31, 0.14)'],
    rule: '#E5E5E5',
    heat: ['#F3F3F3', `rgba(${ACCENT_RGB}, 0.30)`, `rgba(${ACCENT_RGB}, 0.52)`, `rgba(${ACCENT_RGB}, 0.76)`, CARD_ACCENT],
    base: '#FFFFFF',
  },
};

export type InkLevel = 'primary' | 'secondary' | 'muted' | 'accent';

/** The palette for cards drawn IN the app (Library › Stats): the app's own
 *  theme. A share image picks its Light | Dark explicitly instead. */
export function inAppCardPalette(mode: ThemeMode): CardPalette {
  return CARD_PALETTES[mode];
}

/** The palette every card piece below the provider draws with. Dark by
 *  default, so an in-app surface MUST provide `inAppCardPalette` (Stats once
 *  drew white ink on its light cards). */
export const CardPaletteContext = React.createContext<CardPalette>(CARD_PALETTES.dark);

/** The palette in force, with `ink` (a text style, composes with `type()`)
 *  and `inkColor` (bare, for fills and rules). Colour is always a style. */
export function useCardInk(): {
  readonly palette: CardPalette;
  readonly ink: (level: InkLevel) => TextStyle;
  readonly inkColor: (level: InkLevel) => string;
} {
  const palette = React.useContext(CardPaletteContext);
  return {
    palette,
    ink: (level) => ({ color: palette[level] }),
    inkColor: (level) => palette[level],
  };
}
