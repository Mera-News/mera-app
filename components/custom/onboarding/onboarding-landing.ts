// Where onboarding ends: For You with Mera AI on (setup has just asked for facts, so no sheet), Explore
// with it off. The Feed tab is the route; where else to go rides the one-shot page request.
import { router } from 'expo-router';
import { I18nManager } from 'react-native';

import { requestRestart } from '@/lib/app-restart';
import { deleteSetting } from '@/lib/database/services/setting-service';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { openFreeExplore } from '@/lib/subscription/mera-ai-navigation';
import { getMeraAi, hydrateMeraAi } from '@/lib/subscription/use-mera-ai';
import { RTL_LANGUAGES } from '@/lib/supported-languages';

const FEED = '/logged-in/app_container/feed';
/** The billing read runs behind the flow; give it this long to answer before landing on the Feed. */
export const ACCESS_WAIT_MS = 2500;
/** Long enough for the Feed route to commit, so the restart is not blocked. */
const RTL_RESTART_AFTER_MS = 1000;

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

/** The one landing after setup, and after a re-login to a finished device: the first sync now, then `land`.
 *  The startup-tab preference is not consulted (app/logged-in/index.tsx applies it to a returning reader). */
export function finishLanding(): Promise<void> {
    void AppScheduler.trigger('feed-sync', undefined, { bypassDebounce: true });
    const landed = land();
    // A right-to-left language picked on the first-launch track needs a reload to flip the layout, and no
    // restart can happen on /login. So the first moment it can is the Feed: once, after the replace has
    // committed.
    const rtl = RTL_LANGUAGES.has(useAppLanguageStore.getState().appLanguage);
    if (I18nManager.isRTL !== rtl) setTimeout(() => void requestRestart('language'), RTL_RESTART_AFTER_MS);
    return landed;
}
