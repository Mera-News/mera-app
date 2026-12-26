// Changes to your profile: a change whose target row is gone stays listed but offers no Undo, and a
// target deleted between drawing and tapping fails with the toast and reports nothing.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import PersonaAuditScreen from '@/components/custom/persona-audit/PersonaAuditScreen';
import database from '@/lib/database';
import { append } from '@/lib/database/services/persona-change-log-service';
import logger from '@/lib/logger';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/dialog', () => ({ showDialog: jest.fn().mockResolvedValue(true) }));

const seedFact = () =>
    database.write(() =>
        database.get<any>('facts').create((f: any) => {
            f.statement = 'Lives in Utrecht';
            f.createdAt = new Date();
            f.updatedAt = new Date();
        }),
    );
const destroy = (row: any) => database.write(() => row.destroyPermanently());
const log = (actionType: string, targetId: string) =>
    append({ actionType, action: { targetId }, source: 'user', summary: actionType });
const revert = (id: string) => screen.queryByTestId(`persona-audit-revert-${id}`);

beforeAll(initI18nEn);
beforeEach(() => database.write(() => database.unsafeResetDatabase()));
afterEach(() => jest.restoreAllMocks());

describe('persona audit undo', () => {
    it('keeps the row but offers no Undo once the target is deleted', async () => {
        const gone = await seedFact();
        const kept = await seedFact();
        const orphans = [];
        for (const type of ['set_fact_places', 'set_fact_news_stopped', 'set_fact_weight']) orphans.push(await log(type, gone.id));
        for (const type of ['add_topic', 'retire_topic', 'set_topic_weight', 'add_suppression']) orphans.push(await log(type, 'no-such-row'));
        const live = await log('set_fact_places', kept.id);
        const pref = await log('set_publication_pref', 'The Paper');
        await destroy(gone);

        await render(<PersonaAuditScreen onBack={() => {}} />);

        await waitFor(() => expect(revert(live.id)).toBeTruthy());
        expect(revert(pref.id)).toBeTruthy();
        for (const row of orphans) {
            expect(screen.getByTestId(`persona-audit-row-${row.id}`)).toBeTruthy();
            expect(revert(row.id)).toBeNull();
        }
    });

    it('a target deleted after drawing shows the failed toast and reports nothing', async () => {
        const fact = await seedFact();
        const row = await log('set_fact_news_stopped', fact.id);
        const failed = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined as never);
        const ok = jest.spyOn(toastManager, 'showSuccess').mockImplementation(() => undefined as never);
        const report = jest.spyOn(logger, 'captureException').mockImplementation(() => undefined as never);
        await render(<PersonaAuditScreen onBack={() => {}} />);
        await waitFor(() => expect(revert(row.id)).toBeTruthy());

        await destroy(fact);
        await fireEvent.press(revert(row.id)!);

        await waitFor(() => expect(failed).toHaveBeenCalled());
        expect(ok).not.toHaveBeenCalled();
        expect(report).not.toHaveBeenCalled();
        await waitFor(() => expect(revert(row.id)).toBeNull());
    });
});
