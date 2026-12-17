// The Explore setup sheet's draft and its Done: nothing writes before Done, and Done writes only the difference.
import {
    addCountry,
    commitExploreDraft,
    draftChanged,
    draftFollows,
    initialDraft,
    removePage,
    reorder,
    toggleFollow,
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
    follow: jest.fn(async () => {}),
    unfollow: jest.fn(async () => {}),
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
    expect(res).toEqual({ followed: [], failed: 0 });
    expect(p.removeCountry).not.toHaveBeenCalled();
    expect(p.unfollow).not.toHaveBeenCalled();
    expect(p.saveOrder).toHaveBeenCalledWith(['world', 'country:NL', 'pub:p1']);
});

it('removed and added back in one draft writes nothing for that page', async () => {
    let d = removePage(initialDraft(START), 'country:NL');
    d = addCountry(d, 'nl', 'Netherlands');
    d = toggleFollow(d, spiegel, 'Der Spiegel', true);
    d = toggleFollow(d, spiegel, 'Der Spiegel', false);
    const p = ports();
    await commitExploreDraft(d, p);
    expect(p.removeCountry).not.toHaveBeenCalled();
    expect(p.addCountry).not.toHaveBeenCalled();
    expect(p.unfollow).not.toHaveBeenCalled();
    expect(p.follow).not.toHaveBeenCalled();
});

it('Done removes, unfollows, adds, follows in that order, and reports the new follows for the subscribe question', async () => {
    let d = removePage(initialDraft(START), 'country:NL');
    d = toggleFollow(d, spiegel, 'Der Spiegel', true);
    d = addCountry(d, 'DE', 'Germany');
    d = toggleFollow(d, nos, 'NOS', false);
    expect(draftFollows(d, 'p2')).toBe(true);
    expect(draftFollows(d, 'p1')).toBe(false);
    expect(draftFollows(d, 'p9')).toBeUndefined();
    const p = ports();
    const res = await commitExploreDraft(d, p);
    expect(p.removeCountry).toHaveBeenCalledWith('NL');
    expect(p.unfollow).toHaveBeenCalledWith(spiegel);
    expect(p.addCountry).toHaveBeenCalledWith('DE');
    expect(p.follow).toHaveBeenCalledWith(nos);
    expect(p.removeCountry.mock.invocationCallOrder[0]).toBeLessThan(p.follow.mock.invocationCallOrder[0]);
    expect(p.saveOrder).toHaveBeenCalledWith(['world', 'country:DE', 'pub:p2']);
    expect(res).toEqual({ followed: [{ pub: nos, label: 'NOS' }], failed: 0 });
});

it('a followed publication with no chip, unstarred in the search, is unfollowed on Done', async () => {
    const other = { publisherId: 'p3', rawName: 'Le Monde' };
    const d = toggleFollow(initialDraft(START), other, 'Le Monde', true);
    expect(draftFollows(d, 'p3')).toBe(false);
    const p = ports();
    await commitExploreDraft(d, p);
    expect(p.unfollow).toHaveBeenCalledWith(other);
});

it('one failed follow neither stops the rest nor asks the subscribe question for it', async () => {
    let d = toggleFollow(initialDraft(START), nos, 'NOS', false);
    d = addCountry(d, 'FR', 'France');
    const p = ports();
    p.follow.mockRejectedValueOnce(new Error('names unavailable'));
    const res = await commitExploreDraft(d, p);
    expect(res).toEqual({ followed: [], failed: 1 });
    expect(p.addCountry).toHaveBeenCalledWith('FR');
    expect(p.saveOrder).toHaveBeenCalled();
});
