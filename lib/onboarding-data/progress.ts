// Where the reader is in onboarding, and what they have saved so far.
//
// The step is ONE settings row, `onboarding_step`, written on entering each step and cleared at finish.
// It is not on the backup allowlist (settings back up by allowlist, so an unlisted key never travels).
// The row holds a plain string: the flow owns the step union and validates the row on read, so a row
// an older or newer build wrote reads as absent and the flow starts at the first unmet step.
//
// The counts are read from the tables the answers live in, never kept on the side: a resume, or a
// reader who was mid-way through the old wizard, sees exactly what is saved.
import countries from 'i18n-iso-countries';
import { useEffect, useState } from 'react';
import { combineLatest, map, type Observable } from 'rxjs';

import type LocationModel from '@/lib/database/models/Location';
import type PublicationPreferenceModel from '@/lib/database/models/PublicationPreference';
import { observeFacts } from '@/lib/database/services/fact-service';
import { observeAll as observeLocations } from '@/lib/database/services/location-service';
import { observeActive as observeActivePrefs } from '@/lib/database/services/publication-preference-service';
import { groupPrefRowsByPublication } from '@/lib/database/services/publisher-source-names';
import { deleteSetting, getSetting, setSetting } from '@/lib/database/services/setting-service';
import { homeStatement } from '@/lib/home-statement';
import { CANONICAL_LOCATION_KEY } from '@/lib/mera-harness/core/combined-fact';
import { observeActive as observeActiveStories } from '@/lib/database/services/tracked-story-service';

export const ONBOARDING_STEP_SETTING_KEY = 'onboarding_step';

export interface OnboardingCounts {
    /** Alpha-2 of the reader's home country, null before step 1. */
    readonly country: string | null;
    readonly follows: number;
    /** The facts the fact pages added: every fact but the country step's own (it counts as `country`). */
    readonly facts: number;
    /** Publications picked as preferred (one per publication, however many source names it has). */
    readonly sources: number;
}

/** The stored step, or null when there is none or `isStep` rejects it. */
export async function readOnboardingStep<T extends string>(isStep: (value: string) => value is T): Promise<T | null> {
    const raw = await getSetting(ONBOARDING_STEP_SETTING_KEY);
    return raw !== null && isStep(raw) ? raw : null;
}

export async function writeOnboardingStep(id: string): Promise<void> {
    await setSetting(ONBOARDING_STEP_SETTING_KEY, id);
}

export async function clearOnboardingStep(): Promise<void> {
    await deleteSetting(ONBOARDING_STEP_SETTING_KEY);
}

/** The country step's own row: home, no city, typed by the reader. */
export function isCountryRow(l: Pick<LocationModel, 'role' | 'city' | 'provenance'>): boolean {
    return l.role === 'home' && !l.city && l.provenance === 'user';
}

/** Home country: the country step's row first, else any home place (a reader from the old wizard). */
type LocationLike = Pick<LocationModel, 'role' | 'city' | 'provenance' | 'countryCode'>;

export function homeCountryOf(locations: readonly LocationLike[]): string | null {
    const home = locations.find(isCountryRow) ?? locations.find((l) => l.role === 'home');
    return home ? home.countryCode.toUpperCase() : null;
}

/** Named publications marked preferred, one group per publication. */
export function preferredSourceGroups(prefs: readonly PublicationPreferenceModel[]) {
    return groupPrefRowsByPublication(prefs.filter((p) => p.scopeKind == null && p.weight > 0));
}

/** "Lives in the Netherlands" for NL, or null for a code with no country. */
export function countryFactStatement(alpha2: string): string | null {
    const alpha3 = countries.alpha2ToAlpha3(alpha2.toUpperCase());
    return alpha3 ? homeStatement(alpha3) : null;
}

/** The country step's home fact for this country, which the fact pages and their news leave out. */
export function isCountryStepFact(
    fact: { statement: string; questionnaireAttribute?: string | null },
    country: string | null,
): boolean {
    return !!country && fact.questionnaireAttribute === CANONICAL_LOCATION_KEY && fact.statement === countryFactStatement(country);
}

export function countsOf(
    facts: readonly { statement: string; questionnaireAttribute?: string | null }[],
    stories: readonly unknown[],
    locations: readonly LocationLike[],
    prefs: readonly PublicationPreferenceModel[],
): OnboardingCounts {
    const country = homeCountryOf(locations);
    return {
        country,
        follows: stories.length,
        facts: facts.filter((f) => !isCountryStepFact(f, country)).length,
        sources: preferredSourceGroups(prefs).length,
    };
}

export function observeOnboardingCounts(): Observable<OnboardingCounts> {
    return combineLatest([observeFacts(), observeActiveStories(), observeLocations(), observeActivePrefs()]).pipe(
        map(([facts, stories, locations, prefs]) => countsOf(facts, stories, locations, prefs)),
    );
}

/** Live counts; null until the first read lands, so a screen never acts on a false zero. */
export function useOnboardingCounts(): OnboardingCounts | null {
    const [counts, setCounts] = useState<OnboardingCounts | null>(null);
    useEffect(() => {
        const sub = observeOnboardingCounts().subscribe({ next: setCounts, error: () => setCounts(null) });
        return () => sub.unsubscribe();
    }, []);
    return counts;
}
