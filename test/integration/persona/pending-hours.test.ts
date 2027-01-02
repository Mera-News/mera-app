// The flush of the reminder times picked in setup: setup never shows what the server already holds,
// so sending its picks must not write over it. The read and the write go through the real client
// against the mock backend.
import {
    PENDING_HOURS_SETTING_KEY,
    flushPendingNotificationHours,
    savePendingNotificationHours,
} from '@/components/custom/onboarding/pending-notification-hours';
import { convertLocalHoursToUTC } from '@/lib/algorithms/notificationSlotUtils';
import { getSetting } from '@/lib/database/services/setting-service';
import { FIXTURE_ACCOUNT, HttpResponse, graphql, mockGql, mockGqlError, server } from '@/test/helpers';
import { personaFor } from '@/test/mock-backend/fixtures/graphql/persona';

// Picked on the phone, in local time; the row and the server hold UTC.
const PICKED = [7, 20];
const [FIRST, SECOND] = convertLocalHoursToUTC(PICKED);
const OTHER = [3, 11, 15].find((hour) => hour !== FIRST && hour !== SECOND) as number;

const serverHolds = (window: number[]) =>
    server.use(
        mockGql('GetUserPersona', () => ({
            userPersonaByUserId: personaFor(Date.now(), {
                userId: FIXTURE_ACCOUNT.userId,
                preferredNotificationWindow: window,
            }),
        })),
    );

let sent: number[][] = [];

beforeEach(async () => {
    sent = [];
    server.use(
        graphql.mutation('UpdateNotificationWindow', ({ variables }) => {
            const input = (variables as { input: { preferredNotificationWindow: number[] } }).input;
            sent.push(input.preferredNotificationWindow);
            return HttpResponse.json({
                data: { updateNotificationWindow: personaFor(Date.now(), { userId: FIXTURE_ACCOUNT.userId }) },
            });
        }),
    );
    await savePendingNotificationHours(PICKED);
});

it('adds the picked times to the ones the server holds, each once and in order', async () => {
    serverHolds([SECOND, OTHER]);

    await flushPendingNotificationHours(FIXTURE_ACCOUNT.userId);

    expect(sent).toEqual([[FIRST, SECOND, OTHER].sort((a, b) => a - b)]);
    expect(await getSetting(PENDING_HOURS_SETTING_KEY)).toBeNull();
});

it.each([
    ['cannot be read', () => server.use(mockGqlError('GetUserPersona', 'INTERNAL_SERVER_ERROR'))],
    ['are not there', () => server.use(mockGql('GetUserPersona', { userPersonaByUserId: null }))],
])('sends nothing and keeps the picks when the server hours %s', async (_name, arrange) => {
    arrange();

    await flushPendingNotificationHours(FIXTURE_ACCOUNT.userId);

    expect(sent).toEqual([]);
    expect(await getSetting(PENDING_HOURS_SETTING_KEY)).not.toBeNull();
});

it('keeps a time picked while the earlier ones are on their way', async () => {
    serverHolds([OTHER]);
    server.use(
        graphql.mutation('UpdateNotificationWindow', async ({ variables }) => {
            sent.push((variables as { input: { preferredNotificationWindow: number[] } }).input.preferredNotificationWindow);
            await savePendingNotificationHours([...PICKED, 21]);
            return HttpResponse.json({
                data: { updateNotificationWindow: personaFor(Date.now(), { userId: FIXTURE_ACCOUNT.userId }) },
            });
        }),
    );

    await flushPendingNotificationHours(FIXTURE_ACCOUNT.userId);

    expect(sent).toHaveLength(1);
    expect(JSON.parse((await getSetting(PENDING_HOURS_SETTING_KEY)) ?? '[]')).toEqual(convertLocalHoursToUTC([...PICKED, 21]));
});
