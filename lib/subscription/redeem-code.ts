// Manage plan > Redeem a code: the store runs offer codes end to end. Mera
// keeps no code list and records no redemption (owner); the plan arrives
// through the normal webhook. The app learns of it from the entitlement-sync
// task (foreground, every 15 minutes) and from RevenueCat's customer-info
// listener, whose tier rise forces a billing read now and at 60s
// (`noteStoreTierRise`), which is what lifts a read hold mid-session.
//
// The purchase hold comes FIRST on iOS (the sheet is a departure and a return; the release is
// timer-owned, never a finally). Android takes it inside `openPlans` (handleViewPlans).

import { showDialog } from '@/lib/dialog';
import i18next from 'i18next';
import logger from '@/lib/logger';
import { holdRestartAcrossPurchase } from '@/lib/subscriptions/subscribe-flow';
import { Platform } from 'react-native';
import Purchases from 'react-native-purchases';

/** iOS: Apple's code sheet. Android: Google's Play Store redeem page rejects custom promo codes,
 *  which work only in the billing sheet, so the reader is told the steps and taken to the plans. */
export async function redeemOfferCode(openPlans: () => Promise<void>): Promise<void> {
    try {
        if (Platform.OS === 'ios') {
            holdRestartAcrossPurchase('purchase');
            await Purchases.presentCodeRedemptionSheet();
            return;
        }
        const t = i18next.t.bind(i18next);
        const go = await showDialog({
            title: t('subscription.redeemAndroidTitle'),
            body: t('subscription.redeemAndroidBody'),
            confirmLabel: t('subscription.viewPlans'),
            cancelLabel: t('common.cancel'),
        });
        if (go) await openPlans();
    } catch (error) {
        logger.captureException(error, { tags: { component: 'redeemOfferCode', platform: Platform.OS } });
    }
}
