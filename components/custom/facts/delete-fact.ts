// The question before a fact goes, and the deleting. Shared by the fact page's menu and the fact card.
import type { TFunction } from 'i18next';

import { deleteFact } from '@/lib/database/services/fact-service';
import { showDialog } from '@/lib/dialog';
import logger from '@/lib/logger';
import { toastManager } from '@/lib/toast-manager';

import { sentenceCase } from './sentence-case';

/** True = deleted. */
export async function confirmDeleteFact(fact: { id: string; statement: string }, t: TFunction): Promise<boolean> {
    const ok = await showDialog({
        title: t('configPanel.deleteFactTitle'),
        body: `${t('configPanel.deleteFactConfirm')}\n\n${sentenceCase(fact.statement)}`,
        warning: t('configPanel.deleteFactWarning'),
        confirmLabel: t('configPanel.yesDelete'),
        cancelLabel: t('common.cancel'),
        destructive: true,
    });
    if (!ok) return false;
    try {
        await deleteFact(fact.id);
        toastManager.showSuccess(t('configPanel.factDeletedTitle'), t('configPanel.factDeletedDescription'));
        return true;
    } catch (error) {
        logger.error('[confirmDeleteFact] deleteFact failed', error, { factId: fact.id });
        toastManager.showError(t('configPanel.deleteFailedTitle'), t('configPanel.deleteFailedDescription'));
        return false;
    }
}
