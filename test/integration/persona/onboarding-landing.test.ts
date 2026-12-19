// Where onboarding lands: Mera AI on (paid, trial, or enforcement off) goes to For You's Profile page
// with the Add a fact sheet over it, Mera AI off to the locked For You screen with no sheet.
import { router } from 'expo-router';

import { land } from '@/components/custom/onboarding/onboarding-landing';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';

const mockOpenProfile = jest.fn();
jest.mock('@/lib/subscription/mera-ai-navigation', () => ({
    openForYouProfileWithAddFact: () => mockOpenProfile(),
}));
jest.mock('@/lib/subscription/use-mera-ai', () => ({
    ...jest.requireActual('@/lib/subscription/use-mera-ai'),
    hydrateMeraAi: jest.fn(async () => undefined),
}));

const FEED = '/logged-in/app_container/feed';

beforeEach(() => {
    jest.restoreAllMocks();
    mockOpenProfile.mockClear();
    jest.spyOn(router, 'replace').mockImplementation(() => undefined);
    useSubscriptionStore.setState({ serverTier: null, lastKnownTier: null, trialEndsAt: null, serverPaid: null, tier: null });
});

it('Mera AI on (a paid plan) lands on the Profile page with the Add a fact sheet', async () => {
    useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: true });
    await land();
    expect(router.replace).toHaveBeenCalledWith(FEED);
    expect(mockOpenProfile).toHaveBeenCalledTimes(1);
});

it('Mera AI on while enforcement is off (the server answers starter) lands the same way', async () => {
    useSubscriptionStore.setState({ serverTier: 'starter' });
    await land();
    expect(mockOpenProfile).toHaveBeenCalledTimes(1);
});

it('Mera AI off lands on the locked For You screen and opens no sheet', async () => {
    useSubscriptionStore.setState({ serverTier: 'none' });
    await land();
    expect(router.replace).toHaveBeenCalledWith(FEED);
    expect(mockOpenProfile).not.toHaveBeenCalled();
});

it('an answer that never comes (unknown) opens no sheet, after a bounded wait', async () => {
    await land(20);
    expect(router.replace).toHaveBeenCalledWith(FEED);
    expect(mockOpenProfile).not.toHaveBeenCalled();
});
