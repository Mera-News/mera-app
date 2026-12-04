// The stored home statement for a country ("Lives in the Netherlands"), in English as every statement is.
// The home chip and onboarding's country step write the same words, so a later home can find and replace it.
import { getCountryName } from '@/lib/algorithms/country-utils';

// English names that take "the". shortcut: English only and short, extend when a country reads wrong;
// other languages carry the English text until translated.
const TAKES_THE = new Set([
    'Netherlands', 'United States', 'United States of America', 'United Kingdom', 'Philippines',
    'United Arab Emirates', 'Bahamas', 'Gambia', 'Czech Republic', 'Maldives', 'Seychelles', 'Comoros',
    'Marshall Islands', 'Solomon Islands', 'Central African Republic', 'Dominican Republic',
    'Democratic Republic of the Congo', 'Republic of the Congo', 'Cayman Islands', 'Cook Islands',
    'Faroe Islands', 'Turks and Caicos Islands',
]);

export function takesThe(englishName: string): boolean {
    return TAKES_THE.has(englishName);
}

/** "Lives in the Netherlands" for alpha-3 NLD. */
export function homeStatement(alpha3: string): string {
    const name = getCountryName(alpha3);
    return `Lives in ${takesThe(name) ? `the ${name}` : name}`;
}
