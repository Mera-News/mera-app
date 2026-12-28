// You > Settings > Notifications draws onboarding's own time picker (owner): the hour wheel with Save and
// the saved hours as chips. A Save or a Remove reaches the server through the screen's hook. Real screen,
// hook, notification service, Apollo over MSW and in-memory DB; expo-notifications mocked by the setup.
import React from 'react';
import * as Notifications from 'expo-notifications';
import { act, configure, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import NotificationSettingsScreen from '@/components/custom/config-mera/NotificationSettingsScreen';
import database from '@/lib/database';
import { useUserStore } from '@/lib/stores/user-store';
import { resetToastQueue } from '@/lib/toast/toast-queue';
import { FIXTURE_ACCOUNT, graphql, HttpResponse, initI18nEn, mockGql, server, signInFixtureAccount } from '@/test/helpers';
import { personaFor } from '@/test/mock-backend/fixtures/graphql/persona';

// NativeWind's setColorScheme throws under jest without darkMode: class.
jest.mock('@/components/ui/gluestack-ui-provider', () => ({ GluestackUIProvider: ({ children }: { children?: React.ReactNode }) => children }));

configure({ asyncUtilTimeout: 20_000 });

const permissions = Notifications.getPermissionsAsync as unknown as jest.Mock;

const toUtc = (local: number) => {
    const d = new Date();
    d.setHours(local, 0, 0, 0);
    return d.getUTCHours();
};

function serverPersona(localHours: number[]) {
    server.use(
        mockGql('GetUserPersona', (v: Record<string, unknown>) => ({
            userPersonaByUserId: personaFor(Date.now(), {
                userId: (v.userId as string) ?? FIXTURE_ACCOUNT.userId,
                notificationsEnabled: true,
                preferredNotificationWindow: localHours.map(toUtc),
            }),
        })),
    );
}

function recordWindows(): number[][] {
    const sent: number[][] = [];
    server.use(
        graphql.mutation('UpdateNotificationWindow', ({ variables }) => {
            const input = (variables as { input: { preferredNotificationWindow: number[] } }).input;
            sent.push(input.preferredNotificationWindow);
            return HttpResponse.json({
                data: { updateNotificationWindow: personaFor(Date.now(), { preferredNotificationWindow: input.preferredNotificationWindow }) },
            });
        }),
    );
    return sent;
}

const chips = () => screen.queryAllByTestId(/^hour-picker-\d+$/).map((c) => c.props.testID);
const press = (id: string) => act(async () => void fireEvent.press(screen.getByTestId(id, { includeHiddenElements: true })));
const saveOff = () => screen.getByTestId('hour-picker-save').props.accessibilityState?.disabled;

describe('Settings > Notifications time picker', () => {
    beforeAll(initI18nEn);

    beforeEach(async () => {
        resetToastQueue();
        useUserStore.setState({ userPersona: null });
        permissions.mockReset().mockResolvedValue({ status: 'granted' });
        await signInFixtureAccount();
    });

    afterEach(async () => {
        await new Promise((r) => setTimeout(r, 25));
        await database.write(async () => {});
    });

    it('shows the stored hours as chips over the hour wheel, and Save adds the chosen hour and saves it', async () => {
        serverPersona([7, 20]);
        const sent = recordWindows();
        await render(<NotificationSettingsScreen onBack={() => {}} />);

        await screen.findByTestId('hour-picker-wheel');
        expect(chips()).toEqual(['hour-picker-7', 'hour-picker-20']);
        expect(screen.queryByTestId('notifications-selected-count')).toBeNull();

        // No hour is chosen until the reader chooses one.
        expect(saveOff()).toBe(true);
        await press('hour-picker-wheel-9');
        expect(saveOff()).toBe(false);
        await press('hour-picker-save');
        expect(screen.queryByTestId('hour-picker-wheel')).toBeNull();

        expect(chips()).toEqual(['hour-picker-7', 'hour-picker-9', 'hour-picker-20']);
        await waitFor(() => expect(sent).toHaveLength(1));
        expect(sent[0]).toEqual([7, 9, 20].map(toUtc));
    });

    it('"+ Add" opens the wheel with nothing chosen, and a saved hour is not added twice', async () => {
        serverPersona([7, 20]);
        const sent = recordWindows();
        await render(<NotificationSettingsScreen onBack={() => {}} />);

        await screen.findByTestId('hour-picker-wheel');
        await press('hour-picker-wheel-7');
        await press('hour-picker-save');
        expect(chips()).toEqual(['hour-picker-7', 'hour-picker-20']);
        await press('hour-picker-add');
        expect(saveOff()).toBe(true);
        await act(() => new Promise<void>((r) => setTimeout(r, 1000)));
        expect(sent).toEqual([]);
    });

    it('a chip tap offers Remove, which drops the hour and saves the rest', async () => {
        serverPersona([7, 20]);
        const sent = recordWindows();
        await render(<NotificationSettingsScreen onBack={() => {}} />);

        await fireEvent.press(await screen.findByTestId('hour-picker-7'));
        await act(async () => fireEvent.press(screen.getByTestId('hour-picker-remove')));

        expect(chips()).toEqual(['hour-picker-20']);
        await waitFor(() => expect(sent).toHaveLength(1));
        expect(sent[0]).toEqual([toUtc(20)]);
    });
});
