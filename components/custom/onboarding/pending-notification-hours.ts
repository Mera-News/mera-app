// The hours picked in setup, and those a server call has not taken yet. Setup writes them on every Save
// and Remove and reads them back here; `flushPendingNotificationHours` adds them to the server's after the
// finish, and from the launch gate once setup is done. Never throws.
import { useEffect, useState } from 'react';

import { AccountService } from '@/lib/account-service';
import { convertLocalHoursToUTC, convertUTCHoursToLocal } from '@/lib/algorithms/notificationSlotUtils';
import { deleteSetting, getSetting, setSetting } from '@/lib/database/services/setting-service';
import logger from '@/lib/logger';
import { isOnline } from '@/lib/stores/network-store';

export const PENDING_HOURS_SETTING_KEY = 'pending_notification_hours';

const readers = new Set<() => void>();

/** Local hours as the screen holds them; stored as UTC, the form the server takes. None clears the row. */
export async function savePendingNotificationHours(localHours: number[]): Promise<void> {
    try {
        if (localHours.length === 0) await deleteSetting(PENDING_HOURS_SETTING_KEY);
        else await setSetting(PENDING_HOURS_SETTING_KEY, JSON.stringify(convertLocalHoursToUTC(localHours)));
    } catch (error) {
        logger.warn('[onboarding] could not keep notification hours', { error: String(error) });
    }
    readers.forEach((read) => read());
}

/** The row's hours in local time, following each save; null while inactive or not read yet. */
export function usePendingNotificationHours(active: boolean): number[] | null {
    const [hours, setHours] = useState<number[] | null>(null);
    useEffect(() => {
        if (!active) return undefined;
        const read = () =>
            void getSetting(PENDING_HOURS_SETTING_KEY)
                .then((raw) => convertUTCHoursToLocal(JSON.parse(raw ?? '[]') as number[]).sort((a, b) => a - b))
                .catch((): number[] => [])
                .then(setHours);
        readers.add(read);
        read();
        return () => void readers.delete(read);
    }, [active]);
    return active ? hours : null;
}

export async function flushPendingNotificationHours(userId: string): Promise<void> {
    try {
        const raw = await getSetting(PENDING_HOURS_SETTING_KEY);
        if (!raw || !isOnline()) return;
        const hours: unknown = JSON.parse(raw);
        if (!Array.isArray(hours) || hours.length === 0) {
            await deleteSetting(PENDING_HOURS_SETTING_KEY);
            return;
        }
        // Added to what the server holds, never written over it: setup does not show those hours.
        const held = (await AccountService.getUserPersona(userId))?.preferredNotificationWindow;
        if (!held) return;
        const merged = [...new Set([...held, ...(hours as number[])])].sort((a, b) => a - b);
        await AccountService.updateNotificationPreferences(userId, merged);
        // A time picked while this was on its way is not sent yet: its row waits for the next flush.
        if ((await getSetting(PENDING_HOURS_SETTING_KEY)) === raw) await deleteSetting(PENDING_HOURS_SETTING_KEY);
    } catch (error) {
        logger.warn('[onboarding] notification hours not sent yet', { error: String(error) });
    }
}
