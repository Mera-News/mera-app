// Whether the reader already has a home: a residence fact (canonical location key) or the country they typed
// (a city-less row of provenance user, `isOwnCountryRow`; a news country is not one). Places carry no role.
// The chip hides on either, so it never adds a second, conflicting home fact (D16/D21). The World row reads
// `useHasHomeFact` for the same rule.
import { useEffect, useState } from 'react';
import { combineLatest } from 'rxjs';

import { getFacts, observeFacts } from '@/lib/database/services/fact-service';
import { getAll as getAllLocations, observeAll as observeLocations } from '@/lib/database/services/location-service';
import { CANONICAL_LOCATION_KEY } from '@/lib/mera-harness/core/combined-fact';
import { isNewsRow, isOwnCountryRow } from '@/lib/algorithms/place-order';

const isHomeFact = (f: { questionnaireAttribute?: string }) => f.questionnaireAttribute === CANONICAL_LOCATION_KEY;

export async function hasHomeFact(): Promise<boolean> {
    const [facts, locations] = await Promise.all([getFacts(), getAllLocations()]);
    return facts.some(isHomeFact) || locations.some(isOwnCountryRow);
}

/** Null until the first read, so a caller never flashes the chip for a reader who has a home. */
export function useHasHomeFact(): boolean | null {
    const [has, setHas] = useState<boolean | null>(null);
    useEffect(() => {
        const sub = combineLatest([observeFacts(), observeLocations()]).subscribe({
            next: ([facts, locations]) => setHas(facts.some(isHomeFact) || locations.some(isOwnCountryRow)),
            error: () => setHas(null),
        });
        return () => sub.unsubscribe();
    }, []);
    return has;
}

/** The country the reader asked for news from, the chip's first suggestion. */
export function useNewsCountry(): string | null {
    const [code, setCode] = useState<string | null>(null);
    useEffect(() => {
        const sub = observeLocations().subscribe((locations) => setCode(locations.find(isNewsRow)?.countryCode ?? null));
        return () => sub.unsubscribe();
    }, []);
    return code;
}
