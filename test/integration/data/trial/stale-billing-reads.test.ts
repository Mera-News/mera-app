// A billing read sent before a trial or a purchase must not answer for, or overwrite, the read sent
// after it: that turned Mera AI off again right after a trial started.
import { waitFor } from '@testing-library/react-native';
import { refreshUserBillingAfterPurchase } from '@/lib/billing-service';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { resetEntitlementSyncState, syncEntitlement } from '@/lib/subscription/entitlement-sync';
import { graphql, HttpResponse, server, signInFixtureAccount } from '@/test/helpers';

/** Every billing and lapse read, held until the test answers it with a tier. */
function holdBillingReads() {
    const held: { name: string; answer: (tier: string) => void }[] = [];
    for (const name of ['GetUserBilling', 'GetUserBillingLapseState']) {
        server.use(
            graphql.query(name, async () => {
                const tier = await new Promise<string>((answer) => held.push({ name, answer }));
                return HttpResponse.json({
                    data: {
                        userBilling: {
                            __typename: 'UserBilling',
                            subscriptionTier: tier,
                            dailyArticleLimit: 10,
                            articlesUsedToday: 0,
                            entitlementExpiresAt: tier === 'none' ? null : '2030-01-01T00:00:00.000Z',
                            resetAt: null,
                            grantExpiresAt: null,
                            hasEverSubscribed: tier !== 'none',
                            showLapseInterstitial: false,
                        },
                    },
                });
            }),
        );
    }
    return held;
}

beforeEach(async () => {
    useSubscriptionStore.getState().reset();
    resetEntitlementSyncState();
    await signInFixtureAccount();
});

it('a forced sync sends its own reads, and the older answer is not written', async () => {
    const held = holdBillingReads();
    const older = syncEntitlement();
    await waitFor(() => expect(held).toHaveLength(2));
    const newer = syncEntitlement({ force: true });
    await waitFor(() => expect(held).toHaveLength(4));

    held.slice(2).forEach((r) => r.answer('individual'));
    await newer;
    held.slice(0, 2).forEach((r) => r.answer('none'));
    await older;

    expect(useSubscriptionStore.getState().serverTier).toBe('individual');
    expect(useSubscriptionStore.getState().hasEverSubscribed).toBe(true);
});

it('a purchase sends its own read, and a sync from before it is not written', async () => {
    const held = holdBillingReads();
    const older = syncEntitlement();
    await waitFor(() => expect(held).toHaveLength(2));
    const purchase = refreshUserBillingAfterPurchase('none', { attempts: 1, purchasedTier: 'individual' });
    await waitFor(() => expect(held).toHaveLength(3));

    held[2].answer('individual');
    const { billing, confirmed } = await purchase;
    expect(confirmed).toBe(true);
    useSubscriptionStore.getState().setServerBilling(billing!);
    held.slice(0, 2).forEach((r) => r.answer('none'));
    await older;

    expect(useSubscriptionStore.getState().serverTier).toBe('individual');
});
