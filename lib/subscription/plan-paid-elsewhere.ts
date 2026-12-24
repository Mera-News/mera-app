import i18next from 'i18next';
import type { CustomerInfo } from 'react-native-purchases';
import { showDialog } from '@/lib/dialog';
import { billingStoreWords, getActiveTier, getPlanPaidElsewhere } from '@/lib/revenuecat';

/**
 * True when buying on this phone would start a second plan (`getPlanPaidElsewhere`), once the reader has closed the
 * notice shown in place of the store: which plan is held, and where it is billed or when our grant ends.
 */
export async function stoppedByPlanPaidElsewhere(info: CustomerInfo | null): Promise<boolean> {
    const held = getPlanPaidElsewhere(info);
    if (!held) return false;
    const t = i18next.t.bind(i18next);
    const date = held.expirationDate && new Date(held.expirationDate).toLocaleDateString(i18next.language, { year: 'numeric', month: 'long', day: 'numeric' });
    await showDialog({
        title: t(getActiveTier(info) === 'professional' ? 'subscription.planProfessional' : 'subscription.planIndividual'),
        body: held.store !== 'PROMOTIONAL' ? t(`subscription.billed${billingStoreWords(info)}`) : date ? t('subscription.promoEndsNoRenew', { date }) : t('subscription.lifetime'),
        confirmLabel: t('common.ok'),
    });
    return true;
}
