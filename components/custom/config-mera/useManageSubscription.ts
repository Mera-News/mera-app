import { getLocales } from 'expo-localization';
import i18next from 'i18next';
import { fetchUserBilling, refreshUserBillingAfterPurchase } from '@/lib/billing-service';
import { resolvePlanDisplay } from '@/lib/algorithms/plan-display';
import type { UserBillingInfo } from '@/lib/generated/graphql-types';
import logger from '@/lib/logger';
import { showDialog } from '@/lib/dialog';
import { checkRequirements } from '@/lib/mera-protocol-toolkit/core/systemRequirements';
import { builtInAvailability } from '@/lib/mera-protocol-toolkit/core/text-engine';
import { holdRestartAcrossPurchase } from '@/lib/subscriptions/subscribe-flow';
import { billingStoreWords, getActiveEntitlementInfo, getActiveTier, getCustomerInfoSafe, getOfferingSafe, getPlanPaidElsewhere, logRevenueCatDiagnostics } from '@/lib/revenuecat';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { showSubscriptionActivatedToast } from '@/lib/subscription/activation-toast';
import { rememberLastKnownTier } from '@/lib/subscription/last-known-tier';
import { RTL_LANGUAGES } from '@/lib/supported-languages';
import { useCallback, useEffect, useRef, useState } from 'react';
import Purchases, { type CustomerInfo, type PurchasesEntitlementInfo, type PurchasesOffering } from 'react-native-purchases';
import RevenueCatUI, { PAYWALL_RESULT } from 'react-native-purchases-ui';
import { paywallValues } from './paywall-values';

/** `confirming` from the purchase until billing confirms it; `timed-out` when both poll budgets are spent. */
export type PurchaseStatus = 'idle' | 'confirming' | 'confirmed' | 'timed-out';

/**
 * The offering whose paywall to show: the live one, or the one its RevenueCat metadata names (`paywall_offering`),
 * which is how a new paywall goes live and comes back without an app update. A dev build can name one itself.
 */
async function offeringToShow(): Promise<{ offering: PurchasesOffering | null; handedOver: boolean }> {
    const live = await getOfferingSafe();
    const next = (__DEV__ && process.env.EXPO_PUBLIC_PAYWALL_OFFERING) || live?.metadata?.paywall_offering;
    const other = typeof next === 'string' ? await getOfferingSafe(next) : null;
    return { offering: other ?? live, handedOver: other !== null };
}

/**
 * RevenueCat lays a paywall out by its own locale, picked from the phone's languages, never the app's. When the two
 * read in opposite directions, the locale to force; else null.
 */
function paywallLocale(): string | null {
    const lang = i18next.language;
    const phone = getLocales().map((l) => l.languageCode);
    const rtl = (code?: string | null) => code === 'ar' || code === 'he';
    if (RTL_LANGUAGES.has(lang)) return rtl(phone[0]) ? null : lang === 'he' ? 'he' : 'ar_SA';
    return phone.some(rtl) ? 'en_US' : null;
}

/** The paywall's values; undefined when they cannot be made, so they never keep it shut. */
async function valuesFor(offering: PurchasesOffering, info: CustomerInfo | null) {
    try {
        // `supported` also passes a phone with Apple Intelligence switched off, where Free has no Mera AI yet.
        const phoneAi = await Promise.all([checkRequirements(), builtInAvailability()]).then(([phone, model]) => phone.supported && model.available, () => false);
        return paywallValues(offering, info, phoneAi);
    } catch (error) {
        logger.captureException(error, { tags: { component: 'ManageSubscriptionScreen', method: 'paywallValues' } });
        return undefined;
    }
}

/** Shown in place of the paywall: which plan is held, and where it is billed or when our grant ends. */
async function showPlanPaidElsewhere(info: CustomerInfo | null, held: PurchasesEntitlementInfo): Promise<void> {
    const t = i18next.t.bind(i18next);
    const date = held.expirationDate && new Date(held.expirationDate).toLocaleDateString(i18next.language, { year: 'numeric', month: 'long', day: 'numeric' });
    await showDialog({
        title: t(getActiveTier(info) === 'professional' ? 'subscription.planProfessional' : 'subscription.planIndividual'),
        body: held.store !== 'PROMOTIONAL' ? t(`subscription.billed${billingStoreWords(info)}`) : date ? t('subscription.promoEndsNoRenew', { date }) : t('subscription.lifetime'),
        confirmLabel: t('common.ok'),
    });
}

export function useManageSubscription() {
    const [billing, setBilling] = useState<UserBillingInfo | null>(null);
    const [loading, setLoading] = useState(true);
    const [purchaseStatus, setPurchaseStatus] = useState<PurchaseStatus>('idle');
    // What a `checkAgain` needs to rerun the polls: the tier held before paying and the tier the store sold.
    const purchase = useRef<{ before: string | null; purchasedTier: string | null; restored: boolean } | null>(null);
    // A purchase completed but the server has not confirmed the new tier yet.
    const activationPending = purchaseStatus === 'confirming';
    const customerInfo = useSubscriptionStore((s) => s.customerInfo);
    const setCustomerInfo = useSubscriptionStore((s) => s.setCustomerInfo);
    const isPremium = useSubscriptionStore((s) => s.isPremium);

    const rcTier = getActiveTier(customerInfo);
    const activeEntitlement = getActiveEntitlementInfo(customerInfo);

    const applyStoreInfo = useCallback(
        (freshCustomerInfo: CustomerInfo | null) => {
            if (freshCustomerInfo) setCustomerInfo(freshCustomerInfo);
        },
        [setCustomerInfo],
    );

    /** Load every panel on this screen. */
    const load = useCallback(async () => {
        const [billingInfo, freshCustomerInfo] = await Promise.all([
            fetchUserBilling(),
            getCustomerInfoSafe(),
        ]);
        setBilling(billingInfo);
        // Mirror the server's verdict into the store so the free-tier
        // state lifts (or falls) app-wide, not just on this screen's usage card.
        useSubscriptionStore.getState().setServerBilling(billingInfo);
        applyStoreInfo(freshCustomerInfo);
        setLoading(false);
    }, [applyStoreInfo]);

    /**
     * Poll billing until the server confirms the purchase. The first poll is awaited; the longer second look
     * runs detached (the caller must not wait on it) and ends in `confirmed` or `timed-out`. The late poll
     * commits its last snapshot even when unconfirmed, on purpose: it is the server's truth, and a DEFERRED
     * App Store plan change never changes the tier at all.
     */
    const pollPurchase = useCallback(async (before: string | null, purchasedTier: string | null, restored: boolean) => {
        setPurchaseStatus('confirming');
        const confirm = (confirmedBilling: UserBillingInfo) => {
            setBilling(confirmedBilling);
            useSubscriptionStore.getState().setServerBilling(confirmedBilling);
            void rememberLastKnownTier(confirmedBilling.subscriptionTier ?? 'none');
            showSubscriptionActivatedToast(confirmedBilling.subscriptionTier, restored);
            setPurchaseStatus('confirmed');
        };
        const first = await refreshUserBillingAfterPurchase(before, { purchasedTier });
        if (first.confirmed && first.billing) return confirm(first.billing);
        void (async () => {
            const later = await refreshUserBillingAfterPurchase(before, {
                attempts: 20,
                intervalMs: 5000,
                backoffFactor: 1,
                purchasedTier,
            });
            if (later.confirmed && later.billing) return confirm(later.billing);
            if (later.billing) {
                setBilling(later.billing);
                useSubscriptionStore.getState().setServerBilling(later.billing);
            }
            setPurchaseStatus('timed-out');
        })();
    }, []);

    /** After PURCHASED/RESTORED: read what the store sold, then poll for the server to agree. */
    const confirmPurchase = useCallback(
        async (before: string | null, restored: boolean) => {
            const info = await getCustomerInfoSafe();
            applyStoreInfo(info);
            purchase.current = { before, purchasedTier: getActiveTier(info), restored };
            await pollPurchase(before, purchase.current.purchasedTier, restored);
        },
        [applyStoreInfo, pollPurchase],
    );

    /** From `timed-out`: rerun both polls for the same purchase. */
    const checkAgain = async () => {
        if (purchaseStatus !== 'timed-out' || !purchase.current) return;
        await pollPurchase(purchase.current.before, purchase.current.purchasedTier, purchase.current.restored);
    };

    useEffect(() => {
        void load();
        // Pending-plan-change probe (dev only, zero UI): dumps the RevenueCat
        // subscription rows so we can settle whether a deferred upgrade is
        // visible client-side at all. See lib/revenuecat.ts describeSubscriptions().
        if (__DEV__) void logRevenueCatDiagnostics();
    }, [load]);

    const handleViewPlans = async () => {
        // Asked again at the tap: the store's answer can be older than this screen.
        const info = (await getCustomerInfoSafe()) ?? customerInfo;
        const elsewhere = getPlanPaidElsewhere(info);
        if (elsewhere) return showPlanPaidElsewhere(info, elsewhere);

        // THE MONEY PATH'S RESTART HOLD, and this is the app's primary purchase
        // route (Profile -> Manage subscription -> View Plans).
        //
        // Every true background -> foreground return reloads the app. Without
        // this, the return that carries the user back from a purchase is the
        // return that throws away the entitlement refresh below, mid-flight:
        // they paid and the app does not know.
        //
        // TAKEN AHEAD OF the paywall, which hands off to the store's purchase sheet.
        //
        // NOT RELEASED HERE, and deliberately not in a `finally`. The release is
        // timer-owned (see holdRestartAcrossPurchase): this function returns
        // while `confirmPurchase` -> `refreshUserBillingAfterPurchase` is still retrying,
        // which is exactly the window the hold exists to cover. Releasing on the
        // way out would release before the thing it protects. The returned
        // immediate release is only valid where nothing was opened and the user
        // provably cannot be away; there is no such path here, so it goes
        // uncalled and the two timers own it.
        holdRestartAcrossPurchase('purchase');
        try {
            let { offering, handedOver } = await offeringToShow();
            const customVariables = offering ? await valuesFor(offering, info) : undefined;
            // The override drops the SDK's offerings, so read this one again. The live paywall keeps its own locale.
            const locale = handedOver ? paywallLocale() : null;
            if (offering && locale) {
                await Purchases.overridePreferredLocale(locale).catch(() => {});
                offering = (await getOfferingSafe(offering.identifier)) ?? offering;
            }
            // Browsing/upgrading from settings — show a close button so the user
            // can dismiss without purchasing (unlike the hard gate).
            const result = await RevenueCatUI.presentPaywall({
                ...(offering ? { offering } : {}),
                ...(customVariables ? { customVariables } : {}),
                displayCloseButton: true,
            }).finally(() => {
                if (locale) void Purchases.overridePreferredLocale(null).catch(() => {});
            });
            // A purchase is a discrete event — refresh on it rather than making
            // the user wait for the next time this screen mounts.
            if (result === PAYWALL_RESULT.PURCHASED || result === PAYWALL_RESULT.RESTORED) {
                await confirmPurchase(billing?.subscriptionTier ?? null, result === PAYWALL_RESULT.RESTORED);
            }
        } catch (error) {
            logger.captureException(error, {
                tags: { component: 'ManageSubscriptionScreen', method: 'viewPlans' },
            });
        }
    };

    const handleCustomerCenter = async () => {
        try {
            await RevenueCatUI.presentCustomerCenter();
            // The user may have cancelled or changed plan in there — re-read
            // once on dismissal instead of showing stale rows.
            await load();
        } catch (error) {
            logger.captureException(error, {
                tags: { component: 'ManageSubscriptionScreen', method: 'customerCenter' },
            });
        }
    };

    // ONE rule, shared with the Settings plan card — see plan-display.ts. The optimistic
    // RevenueCat fallback is kept (a fresh purchase should show its plan name
    // immediately), but it is now MARKED pending rather than asserted as fact,
    // because the access gate has no such fallback and the two screens were
    // free to disagree with the free-tier notice sitting right below them.
    const planDisplay = resolvePlanDisplay({
        serverTier: billing?.subscriptionTier,
        rcTier,
        serverLoaded: billing != null,
    });
    const effectiveTier = planDisplay.tier ?? undefined;
    const isPaid = planDisplay.tier != null;

    return {
        billing,
        loading,
        activationPending,
        purchaseStatus,
        checkAgain,
        isPremium,
        activeEntitlement,
        handleViewPlans,
        handleCustomerCenter,
        planDisplay,
        effectiveTier,
        isPaid,
    };
}
