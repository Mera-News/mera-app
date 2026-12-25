// Where onboarding ends. It asks for no facts (it writes only the home one), so a reader with Mera AI on (a paid plan, the trial, or
// enforcement still off) lands on For You's Profile page with the Add a fact sheet over it, the same
// as after Try free; a reader with Mera AI off lands on the locked For You screen, or on Explore if they
// chose "Continue without Mera AI" on setup's trial page (not the same offer twice in a row). The Feed tab
// is the route; where else to go rides the one-shot page request.
import { router } from 'expo-router';

import { deleteSetting, getSetting, setSetting } from '@/lib/database/services/setting-service';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { openForYouProfileWithAddFact, openFreeExplore } from '@/lib/subscription/mera-ai-navigation';
import { getMeraAi, hydrateMeraAi } from '@/lib/subscription/use-mera-ai';

const FEED = '/logged-in/app_container/feed';
/** The billing read runs behind the flow; give it this long to answer before landing without a sheet. */
export const ACCESS_WAIT_MS = 2500;
/** A row, so it holds across a relaunch before setup ends. Read once, on this device only. */
const WITHOUT_AI_KEY = 'onboarding_without_ai';

export async function markContinuedWithoutAi(): Promise<void> {
    await setSetting(WITHOUT_AI_KEY, 'true').catch(() => undefined);
}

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
    const without = (await getSetting(WITHOUT_AI_KEY).catch(() => null)) !== null;
    if (without) await deleteSetting(WITHOUT_AI_KEY).catch(() => undefined);
    router.replace(FEED);
    if (on) openForYouProfileWithAddFact();
    else if (without) openFreeExplore();
}
