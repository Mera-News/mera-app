// How many the reader has for a question, read from the data, never from taps.
import { useExplorePages } from '@/components/custom/explore/use-explore-pages';
import { useOnboardingCounts, useReadFacts } from '@/components/custom/onboarding/flow/deps';
import { usePendingNotificationHours } from '@/components/custom/onboarding/pending-notification-hours';
import { useSetupAgain, type SetupStep } from '@/lib/setup/setup-store';

/** Towns, plus countries that have no town tab. A region's tab never counts: one pick makes up to three tabs.
 *  `all`: every country, so a town picked in a country that is there already counts too. */
export function placesAdded(pageIds: readonly string[], all = false): number {
    const towns = pageIds.filter((id) => id.startsWith('place:') && !id.endsWith('|'));
    const withTown = new Set(towns.map((id) => `country:${id.slice('place:'.length).split('|')[0]}`));
    return towns.length + pageIds.filter((id) => id.startsWith('country:') && (all || !withTown.has(id))).length;
}

/** How many the reader has for this question; null until read (then the card waits). */
export function useSetupAdded(step: SetupStep | null): number | null {
    const again = useSetupAgain();
    const explore = useExplorePages();
    const counts = useOnboardingCounts();
    const facts = useReadFacts();
    const hours = usePendingNotificationHours(step === 'notifications');
    switch (step) {
        case 'live':
            return explore.loaded ? placesAdded(explore.pages.map((p) => p.id), again) : null;
        case 'trust':
            return explore.loaded ? explore.tabs.length : null;
        case 'follow':
            return counts ? counts.follows : null;
        case 'facts':
            return facts ? facts.length : null;
        case 'notifications':
            // This setup's own hours: what the server held before is no answer.
            return hours?.length ?? null;
        default:
            return 0;
    }
}
