// Where onboarding ends. It collects no facts, so a reader with Mera AI on (a paid plan, the trial, or
// enforcement still off) lands on For You's Profile page with the Add a fact sheet over it, the same
// as after Try free; a reader with Mera AI off lands on the locked For You screen. Either way the
// Feed tab is the route; the Profile page and the sheet ride the one-shot page request.
import { router } from 'expo-router';

import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { openForYouProfileWithAddFact } from '@/lib/subscription/mera-ai-navigation';
import { getMeraAi, hydrateMeraAi } from '@/lib/subscription/use-mera-ai';

const FEED = '/logged-in/app_container/feed';
/** The billing read runs behind the flow; give it this long to answer before landing without a sheet. */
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
    const on = getMeraAi() === 'on';
    router.replace(FEED);
    if (on) openForYouProfileWithAddFact();
}
