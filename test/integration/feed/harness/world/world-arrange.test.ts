import { allCountryOptions, countryPillLabel, searchCountryOptions, toCountryOptions } from '@/components/custom/world/world-arrange';

describe('toCountryOptions', () => {
    it('maps the server alpha-3 list to alpha-2 options with English names, dropping GLOBAL and unmappable codes', () => {
        const opts = toCountryOptions(['FRA', 'GLOBAL', 'PYF', 'XKX', 'deu', 'FRA']);
        expect(opts).toEqual([
            { alpha2: 'FR', name: 'France' },
            { alpha2: 'PF', name: 'French Polynesia' },
            { alpha2: 'DE', name: 'Germany' },
        ]);
    });
});

describe('allCountryOptions', () => {
    it('is the whole ISO list on this phone, needing no server', () => {
        const all = allCountryOptions();
        expect(all.length).toBeGreaterThan(200);
        expect(all.map((o) => o.alpha2)).toEqual(expect.arrayContaining(['FR', 'DE', 'NL', 'GB']));
        expect(searchCountryOptions('Ger', 'en').map((o) => o.alpha2)).toContain('DE');
    });
});

describe('searchCountryOptions', () => {
    const all = toCountryOptions(['FRA', 'PYF', 'SPM', 'DEU', 'AFG', 'ZAF']);

    it('puts names starting with the query first, then names containing it', () => {
        const names = searchCountryOptions('Fr', 'en').map((o) => o.name);
        expect(names[0]).toBe('France');
        expect(names.indexOf('French Polynesia')).toBeLessThan(names.indexOf('South Africa'));
    });

    it('offers nothing for an empty query', () => {
        expect(searchCountryOptions('  ', 'en')).toEqual([]);
    });
});

it('searches and names countries in the app language (pt)', () => {
    const hits = searchCountryOptions('Alemanha', 'pt');
    expect(hits[0]).toEqual({ alpha2: 'DE', name: 'Alemanha' });
});

describe('countryPillLabel', () => {
    it("names a country page in the app language, not the English name stored with the scope", () => {
        expect(countryPillLabel({ countryCodeAlpha3: 'NLD', label: 'Netherlands' }, 'ja')).toBe('オランダ');
        expect(countryPillLabel({ countryCodeAlpha3: 'PRT', label: 'Portugal' }, 'de')).toBe('Portugal');
        expect(countryPillLabel({ countryCodeAlpha3: 'DEU', label: 'Germany' }, 'nl')).toBe('Duitsland');
        expect(countryPillLabel({ countryCodeAlpha3: 'NLD', label: 'Netherlands' }, 'en')).toBe('Netherlands');
    });

    it('keeps the stored label when the scope has no alpha-3', () => {
        expect(countryPillLabel({ countryCodeAlpha3: undefined, label: 'Somewhere' }, 'ja')).toBe('Somewhere');
    });
});
