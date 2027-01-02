// What a pick or × in Explore writes besides its tab while setup is on: the first place is the news country
// the other questions read, and a publication gets its star.
import type { ExplorePage } from '@/components/custom/explore/use-explore-pages';
import type { PageId } from '@/components/custom/nav/page-registry';
import { unfollowPublication, type FollowablePublication } from '@/components/custom/publication-preferences/follow-publication';
import { isNewsRow } from '@/lib/algorithms/place-order';
import { deleteUserLocation } from '@/lib/database/services/location-persona-actions';
import { getAll as getAllLocations, setPlaceRemoved } from '@/lib/database/services/location-service';
import type { ExplorePlace } from '@/lib/explore/browse-places';
import { removePublicationTab } from '@/lib/explore/publication-tabs';
import { addWorldCountry, removeWorldCountry } from '@/lib/explore/world-pages';
import { isSetupAgain } from '@/lib/setup/setup-store';
import { readHomeTown, writeHomeTown } from '@/lib/subscription/ensure-country-fact';

import { saveOnboardingCountry } from './deps';

/** After the tabs' own write. Only the first place is the answer; later ones are tabs. A returning reader
 *  with any place on file has theirs already. */
export async function saveSetupPlace(code: string, town?: ExplorePlace): Promise<void> {
    // Read at the call: setup may be left while the rows are read.
    const again = isSetupAgain();
    const rows = await getAllLocations();
    if (again ? rows.length > 0 : rows.some(isNewsRow)) return;
    await saveOnboardingCountry(code);
    await writeHomeTown(town ?? null);
}

const countryOf = (id: string): string => id.slice(id.indexOf(':') + 1).split('|')[0];

/** × on a place's tab. With the country's last tab the answer goes to the next place in the row. A home an
 *  older build wrote is never deleted. */
export async function removeSetupPlace(id: PageId, left: readonly ExplorePage[]): Promise<void> {
    const code = countryOf(id);
    const stillThere = left.some((p) => (p.kind === 'country' || p.kind === 'place') && countryOf(p.id) === code);
    if (stillThere) {
        if ((await readHomeTown())?.placeId === id) await writeHomeTown(null);
        return;
    }
    const rows = (await getAllLocations()).filter((row) => isNewsRow(row) && row.countryCode.toUpperCase() === code);
    if (rows.length === 0) return;
    for (const row of rows) await deleteUserLocation(row);
    // Taking an answer back must not block the country for later.
    await setPlaceRemoved(code, null, false);
    // Its × hid the country while it still had the row. The add unhides it; the remove takes its browse row back.
    await addWorldCountry(code);
    await removeWorldCountry(code);
    if ((await readHomeTown())?.countryCode === code) await writeHomeTown(null);
    const next = left.find((p) => p.kind === 'country' || p.kind === 'place');
    if (!next) return;
    const nextCode = countryOf(next.id);
    // Its town, whatever the tabs' order; a region has no `city` and is no home town.
    const [town] = left.flatMap((p) => (p.kind === 'place' && p.place.city && countryOf(p.id) === nextCode ? [p.place] : []));
    await saveSetupPlace(nextCode, town);
}

/** Picking set the star and the tab, so × takes back both. A tab that cannot go puts the star back. */
export async function removeSetupPublication(pub: FollowablePublication): Promise<void> {
    const res = await unfollowPublication(pub);
    try {
        await removePublicationTab(pub.publisherId);
    } catch (error) {
        await res.undo();
        throw error;
    }
}
