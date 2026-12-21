// The facts_ended inbox row: a tap opens its sheet and restores nothing; Undo brings the ended facts back once,
// and says so once the 7 days are over.
// Rows are written by the real notification service; the restore itself is the client's (tested there).
import { runNotificationAction, tapNotification, useNotificationSheet } from '@/components/custom/notifications/notification-actions';
import { FACTS_ENDED, RESTORE_ENDED_FACTS } from '@/lib/database/services/fact-expiry';
import { notify } from '@/lib/database/services/notification-service';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';
import { t } from 'i18next';

const mockRestore = jest.fn();
jest.mock('@/lib/database/services/fact-expiry', () => ({
    ...jest.requireActual('@/lib/database/services/fact-expiry'),
    restoreEndedFacts: (...a: unknown[]) => mockRestore(...a),
}));

const seed = async () => {
    const context = { statements: 'Visiting family in Porto', count: 1, facts: [{ statement: 'Visiting family in Porto' }], undoUntil: Date.now() + 1000 };
    const row = await notify({
        type: FACTS_ENDED,
        title: 'notifications.factsEndedTitle',
        body: 'notifications.factsEndedBody',
        source: 'test:facts_ended',
        context,
        actions: [{ id: RESTORE_ENDED_FACTS, labelKey: 'notifications.factsEndedUndo' }],
    });
    if (!row) throw new Error('notify returned no row');
    return { row, context };
};

beforeAll(initI18nEn);
beforeEach(() => {
    mockRestore.mockReset();
    jest.spyOn(toastManager, 'showInfo').mockImplementation(() => {});
});

const undo = { id: RESTORE_ENDED_FACTS };

describe('facts_ended notice', () => {
    it('a row tap opens its sheet and brings nothing back', async () => {
        const { row } = await seed();
        await tapNotification(row);
        expect(useNotificationSheet.getState()).toMatchObject({ factsEnded: row, factsEndedOpen: true });
        expect(mockRestore).not.toHaveBeenCalled();
    });

    it('Undo restores the facts from the row context, and a second tap does nothing', async () => {
        mockRestore.mockResolvedValue(true);
        const { row, context } = await seed();
        await runNotificationAction(row, undo);
        expect(mockRestore).toHaveBeenCalledWith(context);
        expect(toastManager.showInfo).toHaveBeenCalledWith(t('notifications.factsEndedRestored'));
        await runNotificationAction(row, undo);
        expect(mockRestore).toHaveBeenCalledTimes(1);
    });

    it('after the 7 days Undo says it is gone', async () => {
        mockRestore.mockResolvedValue(false);
        await runNotificationAction((await seed()).row, undo);
        expect(toastManager.showInfo).toHaveBeenCalledWith(t('notifications.factsEndedUndoGone'));
    });

    it('title and body read as one fact or several', () => {
        expect(t('notifications.factsEndedTitle', { count: 1 })).toBe('A fact ended');
        expect(t('notifications.factsEndedBody', { count: 2, statements: 'A; B' })).toContain('A; B');
    });
});
