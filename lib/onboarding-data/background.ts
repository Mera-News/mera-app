// Work onboarding starts behind the screens so the Feed is ready on landing.
//
// Feed-sync throws "UserPersona not found" until the persona is in the user store, and the new flow has
// no chat to load it, so Meet Mera loads it here: once, again whenever the network comes back while it
// is missing, and again on the next sync kick. A sync asked for before the persona arrives is owed and
// runs as soon as it lands. Follows and facts start their own syncs (trackStoryWithProposal, the topic
// job); the country step asks here.
import { getFacts } from '@/lib/database/services/fact-service';
import { runGeoDerivationSweep } from '@/lib/database/services/geo-derivation-service';
import { deleteUserLocation } from '@/lib/database/services/location-persona-actions';
import { getAll as getAllLocations } from '@/lib/database/services/location-service';
import logger from '@/lib/logger';
import { CANONICAL_LOCATION_KEY } from '@/lib/mera-harness/core/combined-fact';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { useNetworkStore } from '@/lib/stores/network-store';
import { useUserStore } from '@/lib/stores/user-store';

import { isCountryRow } from './progress';

let ownerId: string | null = null;
let loading: Promise<void> | null = null;
let syncOwed = false;
let stopWatchingNetwork: (() => void) | null = null;

const hasPersona = () => !!useUserStore.getState().userPersona?._id;

function runFeedSync(): void {
    syncOwed = false;
    void AppScheduler.trigger('feed-sync', undefined, { bypassDebounce: true }).catch((error: unknown) =>
        logger.warn('[onboarding] feed sync not started', { error: String(error) }),
    );
}

function loadPersona(): Promise<void> {
    if (loading || !ownerId || hasPersona()) return loading ?? Promise.resolve();
    const userId = ownerId;
    loading = (async () => {
        try {
            // Never throws: a failure answers null.
            await useUserStore.getState().fetchUserPersona(userId);
        } finally {
            loading = null;
        }
        if (!hasPersona()) {
            watchNetwork();
            return;
        }
        stopWatchingNetwork?.();
        stopWatchingNetwork = null;
        if (syncOwed) runFeedSync();
    })();
    return loading;
}

function watchNetwork(): void {
    if (stopWatchingNetwork) return;
    stopWatchingNetwork = useNetworkStore.subscribe((state, prev) => {
        if (state.isConnected && !prev.isConnected) void loadPersona();
    });
}

/** Meet Mera, and every resume past it. Idempotent; never throws, never blocks the screen. */
export function startOnboardingBackgroundWork(userId: string): void {
    ownerId = userId;
    void loadPersona();
    // A resume after the place fact's sweep finished, when the app was killed before the release ran.
    void releaseCountryRow().catch((error: unknown) =>
        logger.warn('[onboarding] country row not released', { error: String(error) }),
    );
}

/** Ask for a feed sync now, or as soon as the persona is loaded. */
export function kickOnboardingFeedSync(): void {
    if (hasPersona()) {
        runFeedSync();
        return;
    }
    syncOwed = true;
    void loadPersona();
}

/**
 * Remove the country step's row once the residence fact has its own home row in the same country.
 * A different country keeps both rows. Returns how many rows went.
 */
export async function releaseCountryRow(): Promise<number> {
    const placeFactIds = new Set(
        (await getFacts()).filter((f) => f.questionnaireAttribute === CANONICAL_LOCATION_KEY).map((f) => f.id),
    );
    if (placeFactIds.size === 0) return 0;
    const locations = await getAllLocations();
    const placed = new Set(
        locations
            .filter((l) => !!l.city && l.sourceFactId != null && placeFactIds.has(l.sourceFactId))
            .map((l) => l.countryCode.toUpperCase()),
    );
    const stale = locations.filter((l) => isCountryRow(l) && placed.has(l.countryCode.toUpperCase()));
    for (const row of stale) await deleteUserLocation(row);
    return stale.length;
}

/** After the place fact: wait for its geo sweep (single flight, so this joins the one already running). */
export async function releaseCountryRowAfterSweep(): Promise<void> {
    try {
        await runGeoDerivationSweep({ force: true });
        await releaseCountryRow();
    } catch (error) {
        logger.warn('[onboarding] country row not released', { error: String(error) });
    }
}

/** Test seam: forget the module state between files. */
export function __resetOnboardingBackgroundForTests(): void {
    stopWatchingNetwork?.();
    stopWatchingNetwork = null;
    ownerId = null;
    loading = null;
    syncOwed = false;
}
