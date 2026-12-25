import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { fetchUserBilling } from '@/lib/billing-service';
import type { UserBillingInfo } from '@/lib/generated/graphql-types';
import { getActiveTier } from '@/lib/revenuecat';
import { openForYouProfileWithAddFact, PAYWALL_ROUTE } from '@/lib/subscription/mera-ai-navigation';
import { usePlanPromo } from '@/lib/subscription/plan-promo';
import { startTrial, useServerTrialOffer, type TrialStartResult } from '@/lib/subscription/trial';
import { usePlanAi } from '@/lib/subscription/use-mera-ai';
import { useNetworkStore } from '@/lib/stores/network-store';
import { toastManager } from '@/lib/toast-manager';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { useColors } from '@/lib/theme/tokens';
import { resolvePlanDisplay } from '@/lib/algorithms/plan-display';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { planCardAction, type PlanCardState } from './plan-card';
import ReadingMeter, { useReadingFetch } from './ReadingMeter';

/**
 * The plan card at the TOP of Settings (FinalSettings #1): plan name, one button
 * (`planCardAction`: Try free, Subscribe or See plans, the only plan entry in
 * Settings), then the reading meter. Free has no meter. Offline with nothing known
 * the meter says so; it never shows a made-up figure.
 *
 * Billing is fetched on focus (the tab stays mounted) and again whenever the
 * shared server tier changes, so a purchase made elsewhere shows here at once.
 */
const SettingsUsageCard: React.FC = () => {
    const { t, i18n } = useTranslation();
    const colors = useColors();
    const [billing, setBilling] = useState<UserBillingInfo | null>(null);

    const refreshBilling = useCallback(() => {
        const asked = useSubscriptionStore.getState().serverTier;
        fetchUserBilling()
            .then((fresh) => {
                // The plan changed while this was out: it is old, and the tier effect below asks again.
                if (useSubscriptionStore.getState().serverTier !== asked) return;
                setBilling(fresh);
                // Mirrored into the store so the tier lifts app-wide; this
                // focus refresh also heals a purchase whose webhook outlived
                // every poll.
                useSubscriptionStore.getState().setServerBilling(fresh);
            })
            .catch(() => { /* offline: no figure */ });
    }, []);

    useFocusEffect(
        useCallback(() => {
            refreshBilling();
        }, [refreshBilling]),
    );

    // A purchase confirmed on another screen mirrors into the shared store;
    // re-fetch when the shared tier moves.
    const storeServerTier = useSubscriptionStore((s) => s.serverTier);
    const customerInfo = useSubscriptionStore((s) => s.customerInfo);
    const rcTier = getActiveTier(customerInfo);
    useEffect(() => {
        if (storeServerTier == null) return;
        setBilling((current) => {
            if (current && current.subscriptionTier === storeServerTier) return current;
            refreshBilling();
            return current;
        });
    }, [storeServerTier, refreshBilling]);

    // ONE rule, shared with ManageSubscriptionScreen: see plan-display.ts.
    const planDisplay = resolvePlanDisplay({
        serverTier: billing?.subscriptionTier,
        rcTier,
        serverLoaded: billing != null,
    });
    const planLabel = !planDisplay.known
        ? null
        : planDisplay.tier == null
            ? t('subscription.freePlan')
            : (() => {
                const name =
                    planDisplay.tier === 'professional'
                        ? t('configPanel.professionalPlan')
                        : planDisplay.tier === 'individual'
                            ? t('configPanel.individualPlan')
                            : t('configPanel.starterPlan');
                return planDisplay.pending ? t('subscription.planPending', { plan: name }) : name;
            })();

    const trialOffer = useServerTrialOffer();
    const trialEndsAt = useSubscriptionStore((s) => s.trialEndsAt);
    const serverPaid = useSubscriptionStore((s) => s.serverPaid);
    const planAi = usePlanAi();
    const card: PlanCardState = planCardAction({
        loaded: planDisplay.known,
        paidTier: planDisplay.tier,
        // A pending store plan is paid: the store proved it before the server did.
        paid: planDisplay.pending || serverPaid === true,
        trialEndsAt,
        trialOffer: trialOffer ?? null,
        now: Date.now(),
    });
    const [starting, setStarting] = useState(false);

    const onPress = async () => {
        if (card.button === 'seePlans') return router.push('/logged-in/preferences/manage-subscription');
        if (card.button === 'subscribe') return router.push(PAYWALL_ROUTE);
        if (starting) return;
        setStarting(true);
        try {
            const result: TrialStartResult = await startTrial();
            if (result === 'started') openForYouProfileWithAddFact();
            else if (result === 'used') toastManager.showInfo(t('errors.somethingWentWrong'));
            else {
                // 'offline' is also a start that ran out of time on a connected phone.
                const lost = useNetworkStore.getState().isConnected ? 'errors.networkError' : 'trial.offline';
                toastManager.showInfo(t(result === 'offline' ? lost : 'trial.failed'));
            }
        } finally {
            setStarting(false);
        }
    };

    const buttonText = t(card.button === 'tryFree' ? 'settings.tryFree' : card.button === 'subscribe' ? 'settings.subscribe' : 'feedStatus.seePlans');
    const trialLine = card.trialEndsAt
        ? t('settings.trialEndsOn', { date: new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'long' }).format(new Date(card.trialEndsAt)) })
        : null;

    const reading = useReadingFetch();
    const promo = usePlanPromo();

    return (
        <View
            testID="settings-plan-card"
            // A rounded surface card, as on Profile (owner); no lines.
            style={{
                gap: 10,
                padding: 16,
                borderRadius: 16,
                backgroundColor: colors.surface,
            }}
        >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ flex: 1 }}>
                    {planLabel ? (
                        <Text testID="settings-plan-name" style={{ color: colors.ink, fontSize: 16, fontWeight: '600' }}>
                            {card.plan === 'individual' && card.trialEndsAt ? t('configPanel.individualPlan') : planLabel}
                        </Text>
                    ) : null}
                    <Text testID={trialLine ? 'settings-trial-line' : undefined} style={{ color: colors.ink3, fontSize: 13 }}>
                        {trialLine ?? promo ?? t('you.settings.yourPlan')}
                    </Text>
                </View>
                <Pressable
                    testID="settings-manage-plan"
                    onPress={() => void onPress()}
                    accessibilityRole="button"
                    accessibilityLabel={buttonText}
                    style={{ minHeight: 44, paddingHorizontal: 14, justifyContent: 'center' }}
                >
                    <Text style={{ color: colors.ink, fontSize: 15, fontWeight: '600' }}>{buttonText}</Text>
                </Pressable>
            </View>
            {planAi === 'off' ? null : <ReadingMeter size="card" {...reading} />}
        </View>
    );
};

export default SettingsUsageCard;
