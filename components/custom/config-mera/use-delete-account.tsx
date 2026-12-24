import MeraToast from '@/components/custom/toast/MeraToast';
import { useToast } from '@/components/ui/toast';
import { authClient } from '@/lib/auth-client';
import { deleteSetting, getSetting, setSetting } from '@/lib/database/services/setting-service';
import { showDialog } from '@/lib/dialog';
import { ACCOUNT_DELETION_ASKED_KEY, finishAccountDeletion } from '@/lib/security/local-wipe';
import { useUIStore } from '@/lib/stores/ui-store';
import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Delete account: asks twice, then requests the 30-day deletion, signs out,
 * severs the device binding and wipes. Its row sits above Log out in
 * Settings › Account. Returns the handler that starts the two confirmations.
 */
export function useDeleteAccount(): () => Promise<void> {
    const toast = useToast();
    const { t } = useTranslation();
    const { closeModal, setModalProcessing } = useUIStore();

    const handleDeleteAccount = useCallback(async () => {
        let serverDeleteSucceeded = false;
        try {
            // closeModal also clears isProcessing, so it goes first.
            closeModal('deleteAccount');
            setModalProcessing('deleteAccount', true);

            // On record before the request: an answer lost to a closed app is settled by the next resume.
            const askedBefore = await getSetting(ACCOUNT_DELETION_ASKED_KEY).catch(() => null);
            await setSetting(ACCOUNT_DELETION_ASKED_KEY, '1').catch(() => undefined);

            // authClient.deleteUser() now 404s unconditionally — the server has
            // replaced immediate deletion with a 30-day grace period. `$fetch`
            // resolves `{ data, error }` rather than throwing on a non-2xx
            // response, so success must be read from `error` being absent, not
            // from the call merely completing.
            const { error } = await authClient.$fetch('/request-account-deletion', {
                method: 'POST',
            });
            if (error) {
                // An earlier request may have been taken and its answer lost, so its record stays.
                if (!askedBefore) await deleteSetting(ACCOUNT_DELETION_ASKED_KEY).catch(() => undefined);
                throw error;
            }
            serverDeleteSucceeded = true;

            await finishAccountDeletion();

            toast.show({
                render: () => (
                    <MeraToast
                        tone="success"
                        title={t('preferences.accountDeletionScheduledTitle')}
                        body={t('preferences.accountDeletionScheduledDescription')}
                    />
                ),
            });
        } catch {
            if (!serverDeleteSucceeded) {
                toast.show({
                    render: () => (
                        <MeraToast
                            tone="error"
                            title={t('preferences.deletionFailedTitle')}
                            body={t('preferences.deletionFailedDescription')}
                        />
                    ),
                });
            }
        } finally {
            setModalProcessing('deleteAccount', false);
        }
    }, [closeModal, setModalProcessing, toast, t]);

    // Delete account asks twice before it does anything (App Store 5.1.1(v)).
    const confirmDeleteAccount = useCallback(async () => {
        // A second request would meet a revoked session and report a failure.
        if (useUIStore.getState().modals.deleteAccount.isProcessing) return;
        const first = await showDialog({
            title: t('preferences.deleteAccount'),
            body: t('preferences.deleteAccountConfirmGrace'),
            warning: t('preferences.deleteAccountWarningGrace'),
            confirmLabel: t('preferences.continue'),
            cancelLabel: t('common.cancel'),
            destructive: true,
        });
        if (!first) return;
        const second = await showDialog({
            title: t('preferences.finalConfirmation'),
            body: t('preferences.finalConfirmationBodyGrace'),
            warning: t('preferences.absolutelySure'),
            confirmLabel: t('preferences.yesDeleteAccount'),
            cancelLabel: t('common.cancel'),
            destructive: true,
        });
        if (second) await handleDeleteAccount();
    }, [handleDeleteAccount, t]);

    return confirmDeleteAccount;
}
