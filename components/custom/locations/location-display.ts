// Country display helpers: flags, names and alpha-3 to alpha-2, shared by the
// screens that show a country.

import countries from 'i18n-iso-countries';
// Importing country-utils runs its `registerLocale(en)` side-effect (needed for
// the alpha-2 ↔ alpha-3 / name lookups below).
import { getCountryName } from '@/lib/algorithms/country-utils';

/** Flag emoji from an ISO alpha-2 code (as stored on `locations.countryCode`). */
export function flagForAlpha2(alpha2: string | null | undefined): string {
  const a2 = (alpha2 ?? '').trim().toUpperCase();
  if (a2.length !== 2) return '';
  const codePoints = [...a2].map((c) => 127397 + c.charCodeAt(0));
  return String.fromCodePoint(...codePoints);
}

/** Human country name from an ISO alpha-2 code (via alpha-3 lookup). */
export function countryNameForAlpha2(alpha2: string | null | undefined): string {
  const a2 = (alpha2 ?? '').trim().toUpperCase();
  if (!a2) return '';
  const alpha3 = countries.alpha2ToAlpha3(a2);
  return alpha3 ? getCountryName(alpha3) : a2;
}

/** ISO alpha-3 → alpha-2 (for the manual-entry country picker → storage). */
export function alpha3ToAlpha2(alpha3: string | null | undefined): string | null {
  const a3 = (alpha3 ?? '').trim().toUpperCase();
  if (!a3) return null;
  return countries.alpha3ToAlpha2(a3) ?? null;
}
