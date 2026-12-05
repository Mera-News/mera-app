// Pure: the country matches Sources search shows, by app-language name, English name and alias.
import { localizedCountryName, searchSourceCountries } from '@/components/custom/publication-preferences/country-search';

describe('searchSourceCountries', () => {
    it('names countries in a language the library has, and in English where it has none', () => {
        expect(localizedCountryName('DEU', 'af')).toBe('Duitsland');
        expect(localizedCountryName('DEU', 'no')).toBe('Tyskland');
        expect(localizedCountryName('DEU', 'eo')).toBe('Germany');
        expect(localizedCountryName('DEU', 'tl')).toBe('Germany');
        expect(searchSourceCountries('germany', 'te').map((c) => c.alpha3)).toContain('DEU');
    });

    it('finds Germany by its German name when the app is German', () => {
        const hit = searchSourceCountries('Deutschland', 'de')[0];
        expect(hit).toMatchObject({ alpha2: 'DE', alpha3: 'DEU', name: 'Deutschland' });
    });

    it.each([
        ['USA', 'USA'],
        ['UK', 'GBR'],
    ])('finds %s by its English alias', (query, alpha3) => {
        expect(searchSourceCountries(query, 'en').map((c) => c.alpha3)).toContain(alpha3);
    });

    it('still finds a country by its English name in another language', () => {
        expect(searchSourceCountries('germany', 'de').map((c) => c.alpha3)).toContain('DEU');
    });

    it('ranks start-of-name first and caps at 5', () => {
        expect(searchSourceCountries('an', 'en')).toHaveLength(5);
        // "San Marino" holds "an" too; Andorra starts with it.
        expect(searchSourceCountries('an', 'en')[0].name).toMatch(/^An/);
        expect(searchSourceCountries('fra', 'en')[0].name).toBe('France');
    });

    it('in English uses the name the rest of the app shows, not the official form', () => {
        expect(searchSourceCountries('United States', 'en')[0].name).toBe('United States');
        expect(localizedCountryName('USA', 'en')).toBe('United States');
    });

    it('finds a country by its own name whatever the app language', () => {
        expect(searchSourceCountries('Deutschland', 'en').map((c) => c.alpha3)).toEqual(['DEU']);
        expect(searchSourceCountries('Deutschland', 'en')[0].name).toBe('Germany');
        expect(searchSourceCountries('España', 'de')[0].alpha3).toBe('ESP');
        expect(searchSourceCountries('日本', 'en')[0].alpha3).toBe('JPN');
    });

    it('puts a match in the app language ahead of one in another language', () => {
        expect(searchSourceCountries('Germany', 'en')[0].alpha3).toBe('DEU');
        expect(searchSourceCountries('Indo', 'en')[0].alpha3).toBe('IDN');
    });

    it('stays quiet on what a reader types for a publication', () => {
        // Spitzbergen, in German, must not show up while "Spiegel" is half typed.
        expect(searchSourceCountries('spi', 'en')).toEqual([]);
        for (const q of ['spie', 'spiegel', 'times', 'post', 'welt', 'bild', 'news', 'guardian']) {
            expect(searchSourceCountries(q, 'en')).toEqual([]);
        }
    });

    it('offers nothing for an empty query', () => {
        expect(searchSourceCountries('  ', 'en')).toEqual([]);
    });

    it('names countries in Traditional Chinese for zh-Hant, and finds them typed in it', () => {
        expect(localizedCountryName('DEU', 'zh-Hant')).toBe('德國');
        expect(localizedCountryName('DEU', 'zh-Hans')).toBe('德国');
        expect(searchSourceCountries('荷蘭', 'en').map((h) => h.alpha2)).toContain('NL');
    });

    it('uses the app language codes: Portuguese is pt', () => {
        expect(localizedCountryName('DEU', 'pt')).toBe('Alemanha');
        expect(searchSourceCountries('Alemanha', 'pt')[0]?.alpha2).toBe('DE');
    });
});
