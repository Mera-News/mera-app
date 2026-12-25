// Where onboarding ends: For You with Mera AI on (setup has just asked for facts, so no sheet), Explore
// with it off. The Feed tab is the route; where else to go rides the one-shot page request.
import { router } from 'expo-router';

import { deleteSetting } from '@/lib/database/services/setting-service';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { openFreeExplore } from '@/lib/subscription/mera-ai-navigation';
import { getMeraAi, hydrateMeraAi } from '@/lib/subscription/use-mera-ai';

const FEED = '/logged-in/app_container/feed';
/** The billing read runs behind the flow; give it this long to answer before landing on the Feed. */
export const ACCESS_WAIT_MS = 2500;

/** Resolves once Mera AI is no longer 'unknown', or after `timeoutMs`. */
function settled(timeoutMs: number): Promise<void> {
    if (getMeraAi() !== 'unknown') return Promise.resolve();
    return new Promise((resolve) => {
        const done = () => {
            clearTimeout(timer);
            off();
            resolve();
        };
        const off = useSubscriptionStore.subscribe(() => {
            if (getMeraAi() !== 'unknown') done();
        });
        const timer = setTimeout(done, timeoutMs);
    });
}

export async function land(timeoutMs: number = ACCESS_WAIT_MS): Promise<void> {
    await hydrateMeraAi();
    await settled(timeoutMs);
    // An earlier build's note for "Continue without Mera AI".
    await deleteSetting('onboarding_without_ai').catch(() => undefined);
    router.replace(FEED);
    if (getMeraAi() === 'off') openFreeExplore();
}
