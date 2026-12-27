// How many the reader has for a question, read from the data, never from taps.
import { useEffect, useState } from 'react';

import { useExplorePages } from '@/components/custom/explore/use-explore-pages';
import { useOnboardingCounts, useReadFacts } from '@/components/custom/onboarding/flow/deps';
import { PENDING_HOURS_SETTING_KEY } from '@/components/custom/onboarding/pending-notification-hours';
import { getSetting } from '@/lib/database/services/setting-service';
import type { SetupStep } from '@/lib/setup/setup-store';
import { useUserStore } from '@/lib/stores/user-store';

/** Towns, plus countries that have no town tab. A region's tab never counts: one pick makes up to three tabs. */
export function placesAdded(pageIds: readonly string[]): number {
    const towns = pageIds.filter((id) => id.startsWith('place:') && !id.endsWith('|'));
    const withTown = new Set(towns.map((id) => `country:${id.slice('place:'.length).split('|')[0]}`));
    return towns.length + pageIds.filter((id) => id.startsWith('country:') && !withTown.has(id)).length;
}

/** The hours waiting to be sent; null until read. */
function usePendingHours(active: boolean): number | null {
    const [hours, setHours] = useState<number | null>(null);
    useEffect(() => {
        if (!active) return;
        void getSetting(PENDING_HOURS_SETTING_KEY)
            .then((raw) => (JSON.parse(raw ?? '[]') as number[]).length)
            .catch(() => 0)
            .then(setHours);
    }, [active]);
    return hours;
}

/** How many the reader has for this question; null until read (then the card waits). */
export function useSetupAdded(step: SetupStep | null): number | null {
    const explore = useExplorePages();
    const counts = useOnboardingCounts();
    const facts = useReadFacts();
    const pending = usePendingHours(step === 'notifications');
    const persona = useUserStore((s) => s.userPersona);
    switch (step) {
        case 'live':
            return explore.loaded ? placesAdded(explore.pages.map((p) => p.id)) : null;
        case 'trust':
            return explore.loaded ? explore.tabs.length : null;
        case 'follow':
            return counts ? counts.follows : null;
        case 'facts':
            return facts ? facts.length : null;
        case 'notifications':
            // The server's default window is no answer while notifications are off.
            return pending === null ? null : pending + (persona?.notificationsEnabled ? (persona.preferredNotificationWindow?.length ?? 0) : 0);
        default:
            return 0;
    }
}
