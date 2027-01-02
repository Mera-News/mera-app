// What the reader is told about an OTA update: nothing while it downloads or
// applies (owner). The first launch of a new update writes one quiet
// `app_updated` inbox row, whose tap opens the release notes of every update
// applied since the one this device last ran. The inbox holds ONE update row at
// most. Notes an unopened "App updated" row had are not lost: its notes start
// (`since`) rides on the row that replaces it. Also the store behind the What's
// new card and the once-per-release mark of its feature list. Rows and markers
// stay on this phone; nothing about updates is sent anywhere.
import * as Updates from 'expo-updates';
import i18next from 'i18next';
import { create } from 'zustand';

import { notesSince, parseUpdateNotes, type UpdateNote } from '@/lib/algorithms/update-notes';
import { deleteByTypes, getByTypes, notify } from '@/lib/database/services/notification-service';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import logger from '@/lib/logger';
import { toastManager } from '@/lib/toast-manager';

/** An older build's "Update ready" row. Nothing writes one now; it is removed as before. */
export const UPDATE_AVAILABLE = 'update_available';
export const APP_UPDATED = 'app_updated';
const SOURCE = 'ota';
const UPDATE_ROWS = [UPDATE_AVAILABLE, APP_UPDATED];

/** `{id, at}` of the update this device last ran (`at` is its createdAt ISO, or null). */
export const OTA_LAST_RUNNING_KEY = 'ota_last_running_update';

/** The release whose feature list was opened here, or that a reader new to the app never needs. */
export const WHATS_NEW_KEY = 'whats_new_seen';
/** Bump with a new feature list (NotificationSheetHost). */
export const WHATS_NEW_RELEASE = '1.5.3';
/** An account made after this is new to the app: its features are not news. */
export const WHATS_NEW_RELEASED_AT = Date.parse('2026-12-29T15:00:00Z');
export const markWhatsNewSeen = (): Promise<void> => setSetting(WHATS_NEW_KEY, WHATS_NEW_RELEASE);

/**
 * The open "What's new" card: a row's release notes, or (null) the feature list. With `freshStart` the
 * card is the offer to take the setup tour again. `open` false keeps them for the card's exit.
 */
export const useOpenUpdateNotes = create<{
    open: boolean;
    notes: UpdateNote[] | null;
    freshStart?: { until: string | null; off: boolean };
}>(() => ({ open: false, notes: [] }));

/** The update this session downloaded: `latestContext` reports it pending only after a later native event. */
let fetchedId: string | null = null;

export function rememberFetchedUpdate(id: string): void {
    if (id !== Updates.updateId) fetchedId = id;
}

/**
 * The update downloaded BEFORE now and waiting to launch, or null. Local state
 * only (no network), so a return can decide at once.
 */
export function readyUpdateId(): string | null {
    const context = Updates.latestContext;
    const id = (context?.isUpdatePending ? context.downloadedManifest?.id : undefined) ?? fetchedId;
    return id && id !== Updates.updateId ? id : null;
}

/** The notes starts the update rows still carry: a waiting "Update ready" row's, an unopened "App updated" row's. */
async function carriedStarts(): Promise<string[]> {
    const rows = await getByTypes(UPDATE_ROWS);
    return rows
        .filter((r) => r.type === UPDATE_AVAILABLE || r.status !== 'actioned')
        .map((r) => {
            try {
                const since = (JSON.parse(r.contextJson ?? 'null') as { since?: unknown } | null)?.since;
                return typeof since === 'string' ? since : null;
            } catch {
                return null;
            }
        })
        .filter((s): s is string => s != null);
}

type LastRunning = { id: string; at: string | null };

/** After the restored screen settles, so a screen reader hears the toast once and over the right screen. */
const ANNOUNCE_DELAY_MS = 500;

/**
 * Once per boot: on the first launch of a new update id, the inbox gets ONE
 * `app_updated` row (replacing `update_available` and any older one), however
 * many updates the jump covered, with notes from the oldest unopened start. A
 * fresh marker (new install, a wipe) or an embedded launch (store build,
 * rollback) only records where this device is, and drops a waiting "Update
 * ready" row: its bundle launched or was thrown away, so its Restart is dead.
 */
export async function noticeAppliedUpdate(): Promise<void> {
    try {
        const id = Updates.updateId;
        if (!id) return;
        const raw = await getSetting(OTA_LAST_RUNNING_KEY);
        let prev: LastRunning | null = null;
        try {
            prev = raw ? (JSON.parse(raw) as LastRunning) : null;
        } catch {
            prev = null;
        }
        if (prev?.id === id) return;
        if (prev && !Updates.isEmbeddedLaunch) {
            const since = [...(await carriedStarts()), prev.at].filter((s): s is string => !!s).sort()[0] ?? null;
            const notes = notesSince(parseUpdateNotes(process.env.EXPO_PUBLIC_OTA_NOTES), since);
            // The row first: it replaces older rows, so a crash before the marker
            // write repeats this same single row rather than adding a second one.
            await notify({
                type: APP_UPDATED,
                source: SOURCE,
                title: 'notificationCenter.update.updatedTitle',
                body: 'notificationCenter.update.updatedBody',
                context: { notes, since },
                replaces: UPDATE_ROWS,
            });
        } else {
            await deleteByTypes([UPDATE_AVAILABLE]);
        }
        const next: LastRunning = { id, at: Updates.createdAt ? Updates.createdAt.toISOString() : null };
        await setSetting(OTA_LAST_RUNNING_KEY, JSON.stringify(next));
    } catch (err) {
        logger.captureException(err, { tags: { module: 'ota-notice', method: 'noticeAppliedUpdate' } });
    }
}

/** Says, after a rebuild, that the story or publication the reader was on no longer exists. */
export async function announceAppliedUpdate(missing?: 'story' | 'publication'): Promise<void> {
    if (!missing) return;
    try {
        await new Promise((r) => setTimeout(r, ANNOUNCE_DELAY_MS));
        toastManager.showNoticeToast({
            type: APP_UPDATED,
            fly: false,
            title: i18next.t(
                missing === 'story' ? 'notificationCenter.update.storyGone' : 'notificationCenter.update.publicationGone',
            ),
        });
    } catch (err) {
        logger.captureException(err, { tags: { module: 'ota-notice', method: 'announceAppliedUpdate' } });
    }
}

export function __resetOtaNoticeForTests(): void {
    fetchedId = null;
}
