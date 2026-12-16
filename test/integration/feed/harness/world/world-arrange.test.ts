import { addCountry, filterAddable, initialArrange, removePage, toDraft } from '@/components/custom/nav/arrange-model';

import { allCountryOptions, commitWorldDraft, countryPillLabel, searchCountryOptions, toCountryOptions } from '@/components/custom/world/world-arrange';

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

    it('finds a country removed in this draft again, and re-adding it cancels the removal', () => {
        let draft = initialArrange(['world', 'country:DE', 'country:FR']);
        draft = removePage(draft, 'country:DE');
        const offered = filterAddable(searchCountryOptions('Ger', 'en'), draft);
        expect(offered[0].alpha2).toBe('DE');
        draft = addCountry(draft, offered[0]);
        expect(toDraft(draft)).toEqual({ order: ['world', 'country:FR', 'country:DE'], removed: [], added: [] });
    });

    it('never offers a country still in the draft', () => {
        const draft = initialArrange(['world', 'country:FR']);
        const offered = filterAddable(searchCountryOptions('fr', 'en'), draft).map((o) => o.alpha2);
        expect(offered).not.toContain('FR');
        expect(offered).toContain('PF');
    });
});

it('searches and names countries in the app language (pt)', () => {
    const hits = searchCountryOptions('Alemanha', 'pt');
    expect(hits[0]).toEqual({ alpha2: 'DE', name: 'Alemanha' });
});

describe('commitWorldDraft', () => {
    const ports = () => ({
        addCountry: jest.fn(async () => {}),
        removeCountry: jest.fn(async () => {}),
        saveOrder: jest.fn(),
    });

    it('removes, adds, then saves the order without removed ids and with unplaced additions appended', async () => {
        const p = ports();
        await commitWorldDraft(
            { order: ['country:DE', 'world', 'country:NL', 'country:IN'], removed: ['country:NL'], added: ['fr'] },
            p,
        );
        expect(p.removeCountry).toHaveBeenCalledWith('NL');
        expect(p.addCountry).toHaveBeenCalledWith('fr');
        expect(p.saveOrder).toHaveBeenCalledWith(['country:DE', 'world', 'country:IN', 'country:FR']);
        expect(p.removeCountry.mock.invocationCallOrder[0]).toBeLessThan(p.addCountry.mock.invocationCallOrder[0]);
        expect(p.addCountry.mock.invocationCallOrder[0]).toBeLessThan(p.saveOrder.mock.invocationCallOrder[0]);
    });

    it('keeps an addition where the overlay placed it', async () => {
        const p = ports();
        await commitWorldDraft({ order: ['world', 'country:FR', 'country:DE'], removed: [], added: ['FR'] }, p);
        expect(p.saveOrder).toHaveBeenCalledWith(['world', 'country:FR', 'country:DE']);
    });

    it('never removes World', async () => {
        const p = ports();
        await commitWorldDraft({ order: ['world'], removed: ['world'], added: [] }, p);
        expect(p.removeCountry).not.toHaveBeenCalled();
        expect(p.saveOrder).toHaveBeenCalledWith(['world']);
    });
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
