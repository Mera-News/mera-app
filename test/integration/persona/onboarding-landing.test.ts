// Where onboarding lands: Mera AI on (paid, trial, or enforcement off) goes to For You with no sheet over
// it, Mera AI off to Explore, on the first of the reader's tabs.
import { router } from 'expo-router';

import { finishLanding, land } from '@/components/custom/onboarding/onboarding-landing';
import { usePendingPageStore } from '@/components/custom/nav/navigate-to-page';
import { useAppSheet } from '@/components/custom/sheets/sheet-store';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';

jest.mock('@/lib/subscription/use-mera-ai', () => ({
    ...jest.requireActual('@/lib/subscription/use-mera-ai'),
    hydrateMeraAi: jest.fn(async () => undefined),
}));

const FEED = '/logged-in/app_container/feed';

beforeEach(() => {
    jest.restoreAllMocks();
    usePendingPageStore.setState({ request: null });
    jest.spyOn(router, 'replace').mockImplementation(() => undefined);
    useSubscriptionStore.setState({ serverTier: null, lastKnownTier: null, trialEndsAt: null, serverPaid: null, tier: null });
});

const page = () => usePendingPageStore.getState().request?.page ?? null;

it.each([
    ['a paid plan', { serverTier: 'individual', serverPaid: true }],
    ['enforcement off (the server answers starter)', { serverTier: 'starter' }],
])('Mera AI on (%s) lands on For You, with no sheet', async (_why, state) => {
    useSubscriptionStore.setState(state);
    await land();
    expect(router.replace).toHaveBeenCalledWith(FEED);
    expect(page()).toBeNull();
    expect(useAppSheet.getState().sheet).toBeNull();
});

it('Mera AI off lands on Explore', async () => {
    useSubscriptionStore.setState({ serverTier: 'none' });
    await land();
    expect(router.replace).toHaveBeenCalledWith(FEED);
    expect(page()).toBe('world');
});

it('an answer that never comes (unknown) stays on the Feed, after a bounded wait', async () => {
    await land(20);
    expect(router.replace).toHaveBeenCalledWith(FEED);
    expect(page()).toBeNull();
});

it('the note an earlier build left for "Continue without" is deleted', async () => {
    await setSetting('onboarding_without_ai', 'true');
    await land(20);
    expect(await getSetting('onboarding_without_ai')).toBeNull();
});

it('finishLanding starts a feed sync past the debounce and lands on the Feed', async () => {
    const trigger = jest.spyOn(AppScheduler, 'trigger').mockResolvedValue('ran');
    useSubscriptionStore.setState({ serverTier: 'starter' });
    await finishLanding();
    expect(trigger).toHaveBeenCalledWith('feed-sync', undefined, { bypassDebounce: true });
    expect(router.replace).toHaveBeenCalledWith(FEED);
});
