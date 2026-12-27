// The Explore setup sheet's draft and its Done: nothing writes before Done, and Done writes only the difference.
import {
    addCountry,
    addPlace,
    addTab,
    commitExploreDraft,
    draftChanged,
    initialDraft,
    removePage,
    reorder,
    type DraftPage,
} from '@/components/custom/explore/explore-setup-draft';

const spiegel = { publisherId: 'p1', rawName: 'Der Spiegel', countryCode: 'DEU' };
const nos = { publisherId: 'p2', rawName: 'NOS', countryCode: 'NLD' };
const START: DraftPage[] = [
    { kind: 'world', id: 'world', label: 'World' },
    { kind: 'country', id: 'country:NL', label: 'Netherlands', alpha2: 'NL' },
    { kind: 'publication', id: 'pub:p1', label: 'Der Spiegel', pub: spiegel },
];

const ports = () => ({
    removeCountry: jest.fn(async () => {}),
    addCountry: jest.fn(async () => {}),
    addTab: jest.fn(async () => {}),
    removeTab: jest.fn(async () => {}),
    removePlace: jest.fn(async () => {}),
    addPlace: jest.fn(async () => {}),
    saveOrder: jest.fn(),
});

it('World is reorderable, never removable', () => {
    const d = reorder(removePage(initialDraft(START), 'world'), 0, 2);
    expect(d.pages.map((p) => p.id)).toEqual(['country:NL', 'pub:p1', 'world']);
});

it('an untouched draft writes no page change, only the same order', async () => {
    const d = initialDraft(START);
    expect(draftChanged(d)).toBe(false);
    const p = ports();
    const res = await commitExploreDraft(d, p);
    expect(res).toEqual({ failed: 0 });
    expect(p.removeCountry).not.toHaveBeenCalled();
    expect(p.removeTab).not.toHaveBeenCalled();
    expect(p.saveOrder).toHaveBeenCalledWith(['world', 'country:NL', 'pub:p1']);
});

it('removed and added back in one draft writes nothing for that page', async () => {
    let d = removePage(initialDraft(START), 'country:NL');
    d = addCountry(d, 'nl', 'Netherlands');
    d = removePage(d, 'pub:p1');
    d = addTab(d, spiegel, 'Der Spiegel');
    const p = ports();
    await commitExploreDraft(d, p);
    expect(p.removeCountry).not.toHaveBeenCalled();
    expect(p.addCountry).not.toHaveBeenCalled();
    expect(p.removeTab).not.toHaveBeenCalled();
    expect(p.addTab).not.toHaveBeenCalled();
});

it('Done removes, then adds, then saves the order', async () => {
    let d = removePage(initialDraft(START), 'country:NL');
    d = removePage(d, 'pub:p1');
    d = addCountry(d, 'DE', 'Germany');
    d = addTab(d, nos, 'NOS');
    const p = ports();
    const res = await commitExploreDraft(d, p);
    expect(p.removeCountry).toHaveBeenCalledWith('NL');
    expect(p.removeTab).toHaveBeenCalledWith('p1');
    expect(p.addCountry).toHaveBeenCalledWith('DE');
    expect(p.addTab).toHaveBeenCalledWith(nos);
    expect(p.removeCountry.mock.invocationCallOrder[0]).toBeLessThan(p.addTab.mock.invocationCallOrder[0]);
    expect(p.saveOrder).toHaveBeenCalledWith(['world', 'country:DE', 'pub:p2']);
    expect(res).toEqual({ failed: 0 });
});

it('a new tab goes after the last of its kind, a town after its region, which it brings', () => {
    const town = { city: 'Zzmarkerton', normalized: 'zzmarkerton', region: 'North Holland', countryCode: 'NL' } as never;
    let d = addTab(initialDraft(START), nos, 'NOS');
    d = addCountry(d, 'DE', 'Germany');
    d = addPlace(d, town, 'Netherlands');
    expect(d.pages.map((p) => p.id)).toEqual(['world', 'country:NL', 'place:NL|north holland|', 'place:NL|north holland|zzmarkerton', 'country:DE', 'pub:p1', 'pub:p2']);
});

it.each([
    ['its country and region too', 'United States', { city: 'Brooklyn', normalized: 'brooklyn', region: 'New York', countryCode: 'US' }, ['country:US', 'place:US|new york|', 'place:US|new york|brooklyn']],
    ['no region that is only a code', 'United Kingdom', { city: 'Leeds', normalized: 'leeds', region: 'ENG', countryCode: 'GB' }, ['country:GB', 'place:GB|eng|leeds']],
    ['no region that is its country', 'Singapore', { city: 'Jurong', normalized: 'jurong', region: 'Singapore', countryCode: 'SG' }, ['country:SG', 'place:SG|singapore|jurong']],
    ['a region of its own name', 'Netherlands', { city: 'Utrecht', normalized: 'utrecht', region: 'Utrecht', countryCode: 'NL' }, ['place:NL|utrecht|', 'place:NL|utrecht|utrecht']],
])('a town brings %s, and is the one to open', (_what, country, town, want) => {
    const d = addPlace(initialDraft(START), town, country);
    expect(d.pages.map((p) => p.id).filter((id) => !START.some((p) => p.id === id))).toEqual(want);
    expect(d.added).toBe(want.at(-1));
});

it('one failed tab does not stop the rest and is counted', async () => {
    let d = addTab(initialDraft(START), nos, 'NOS');
    d = addCountry(d, 'FR', 'France');
    const p = ports();
    p.addTab.mockRejectedValueOnce(new Error('names unavailable'));
    const res = await commitExploreDraft(d, p);
    expect(res).toEqual({ failed: 1 });
    expect(p.addCountry).toHaveBeenCalledWith('FR');
    expect(p.saveOrder).toHaveBeenCalled();
});
