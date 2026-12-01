// Which saved pick each onboarding page holds, by id. A page shows the pick it saved, not the nth in save
// order, so replacing follow 1 never moves follow 2 onto its page. Kept in a settings row so a resume finds
// the same pages; a page with no slot yet (an older install) falls back to save order.
import { useSyncExternalStore } from 'react';

import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import logger from '@/lib/logger';

export type PickSlot = 'follow1' | 'follow2' | 'fact1' | 'fact2';
export type PickSlots = Partial<Record<PickSlot, string>>;

const KEY = 'onboarding_pick_slots';

let slots: PickSlots = {};
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

async function load(): Promise<PickSlots> {
    if (loaded) return slots;
    try {
        const raw = await getSetting(KEY);
        // A write that landed while reading wins.
        if (!loaded) slots = { ...(raw ? (JSON.parse(raw) as PickSlots) : {}), ...slots };
    } catch (error) {
        logger.warn('[onboarding] pick slots not read', { error: String(error) });
    }
    loaded = true;
    emit();
    return slots;
}

/** Record the pick a page now holds. */
export async function writeSlot(slot: PickSlot, id: string): Promise<void> {
    await load();
    slots = { ...slots, [slot]: id };
    emit();
    await setSetting(KEY, JSON.stringify(slots));
}

/** The pages' picks, live; empty until the row is read. */
export function usePickSlots(): PickSlots {
    return useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            if (!loaded) void load();
            return () => listeners.delete(listener);
        },
        () => slots,
    );
}

/** Tests start from an empty database: forget what this process read. */
export function resetPickSlots(): void {
    slots = {};
    loaded = false;
}
