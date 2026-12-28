// The reader's Explore publication tabs: the settings row `explore_publications`, filled once from the
// stars and subscriptions of today, on the in-memory DB through the app's own writers. The pod is the
// client's command sink and snapshot; backups go through the real exporter and importer.
import { act, renderHook, waitFor } from '@testing-library/react-native';

import database from '@/lib/database';
import { MUTE_WEIGHT } from '@/lib/algorithms/publication-pref-level';
import {
    hydratePublisherSourceNames,
    persistPublisherSourceNames,
    rememberPublisherSourceNames,
    __clearPublisherSourceNames,
} from '@/lib/database/services/publisher-source-names';
import * as prefService from '@/lib/database/services/publication-preference-service';
import { upsertPreference } from '@/lib/database/services/publication-preference-service';
import { upsertSubscription } from '@/lib/database/services/user-publication-subscription-service';
import { deleteSetting, getSetting, setSetting } from '@/lib/database/services/setting-service';
import {
    addPublicationTab,
    ensurePublicationTabs,
    removePublicationTab,
    resetPublicationTabs,
    usePublicationTabs,
} from '@/lib/explore/publication-tabs';
import logger from '@/lib/logger';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import * as publisherNames from '@/lib/database/services/publisher-source-names';
import { inferenceQueue } from '@/lib/inference/InferenceQueue';
import { platform } from '@/lib/platform';
import { applySnapshot } from '@/lib/sync/apply';
import { COMMAND_REGISTRY_VERSION } from '@/lib/sync/command';
import { buildSnapshot } from '@/lib/sync/snapshot';
import appSchema from '@/lib/database/schema';
import { useAppRoot } from '@/lib/hooks/use-app-root';
import { clearAllStores } from '@/lib/stores';
import * as expoRouter from 'expo-router';
import React from 'react';

import { useExplorePages } from '@/components/custom/explore/use-explore-pages';
import { addBrowsePlace } from '@/lib/explore/browse-places';
import { upsertLocation } from '@/lib/database/services/location-service';
import { exportDevice, importInto, rawRows } from '../backup/support';
import { flush } from '../stores/hydrate-and-wipe/support';

const KEY = 'explore_publications';
const host = platform('test') as { podCommand?: unknown };

const star = (publicationName: string) => upsertPreference({ publicationName, weight: 0.5 });
const hide = (publicationName: string) => upsertPreference({ publicationName, weight: MUTE_WEIGHT });
const subscribe = (publisherId: string, publisherName: string) =>
    upsertSubscription({ publisherId, publisherName, countryCode: 'NLD', sourceNames: [publisherName] });
/** Stars whose publisher this phone knows. */
async function starKnown(...names: string[]) {
    for (const name of names) {
        rememberPublisherSourceNames(`pub-${name}`, [name]);
        await star(name);
    }
}

const stored = async (): Promise<{ publisherId: string | null; rawName: string }[] | null> => {
    const raw = await getSetting(KEY);
    return raw === null ? null : JSON.parse(raw);
};
const storedNames = async () => (await stored())?.map((e) => e.rawName);
const mine = (name: string) => ({ publisherId: `pub-${name}`, rawName: name, countryCode: null });
const others = async () => [
    await rawRows('publication_preferences'),
    await rawRows('user_publication_subscriptions'),
    await getSetting('nav_order_world'),
    await getSetting('explore_browse_countries'),
    await getSetting('explore_suppressed_scopes'),
];

async function tabs() {
    const hook = await renderHook(() => usePublicationTabs());
    return { hook, names: () => hook.result.current?.map((p) => p.rawName) };
}

let reports: jest.SpyInstance;
beforeEach(() => {
    __clearPublisherSourceNames();
    reports = jest.spyOn(logger, 'captureException').mockImplementation(() => '');
});
afterEach(() => {
    delete host.podCommand;
    reports.mockRestore();
});

/** Everything handed to the reporter, as text. */
const reported = () =>
    JSON.stringify(reports.mock.calls.map(([e, c]) => [String(e?.message), e?.stack, c]));

describe('the one-time move', () => {
    it('turns 3 stars and a subscription into 4 tabs, and touches nothing else', async () => {
        await starKnown('Alpha', 'Bravo', 'Charlie');
        await subscribe('pub-Delta', 'Delta');
        await hide('Echo');
        await setSetting('nav_order_world', JSON.stringify(['pub:pub-Charlie', 'world', 'pub:pub-Alpha']));
        await setSetting('explore_browse_countries', '["DE"]');
        const before = await others();

        await ensurePublicationTabs();

        expect(await storedNames()).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta']);
        expect((await stored())![3]).toEqual({ publisherId: 'pub-Delta', rawName: 'Delta', countryCode: 'NLD' });
        expect(await others()).toEqual(before);
    });

    it('writes once when run twice and when two run at once', async () => {
        await starKnown('Alpha');
        const writes = jest.spyOn(database, 'write');
        await Promise.all([ensurePublicationTabs(), ensurePublicationTabs()]);
        await ensurePublicationTabs();
        expect(writes).toHaveBeenCalledTimes(1);
        writes.mockRestore();
    });

    it('writes [] for a reader with no stars', async () => {
        await ensurePublicationTabs();
        expect(await getSetting(KEY)).toBe('[]');
    });

    it('leaves a reader who removed every tab with none after a relaunch', async () => {
        await starKnown('Alpha', 'Bravo');
        await ensurePublicationTabs();
        await removePublicationTab('pub-Alpha');
        await removePublicationTab('pub-Bravo');
        await ensurePublicationTabs();
        expect(await stored()).toEqual([]);
        const { names, hook } = await tabs();
        await waitFor(() => expect(names()).toEqual([]));
        await hook.unmount();
    });

    it('adds no tab for a star made after it', async () => {
        await starKnown('Alpha');
        await ensurePublicationTabs();
        await starKnown('Bravo');
        await ensurePublicationTabs();
        expect(await storedNames()).toEqual(['Alpha']);
    });

    it('runs again after a crash between reading the stars and writing', async () => {
        await starKnown('Alpha');
        const write = jest.spyOn(database, 'write').mockRejectedValueOnce(new Error('Alpha: disk full'));
        await expect(ensurePublicationTabs()).resolves.toBeUndefined();
        write.mockRestore();
        expect(await stored()).toBeNull();
        expect(reported()).not.toContain('Alpha');
        await ensurePublicationTabs();
        expect(await storedNames()).toEqual(['Alpha']);
    });

    it('reseeds over a row that is not JSON and reports it once, without its content', async () => {
        await starKnown('Alpha');
        await setSetting(KEY, '[{"rawName":"Secret Gazette"');
        const { names, hook } = await tabs();
        await waitFor(() => expect(names()).toEqual(['Alpha']));
        await ensurePublicationTabs();
        expect(await storedNames()).toEqual(['Alpha']);
        expect(reports).toHaveBeenCalledTimes(1);
        expect(reported()).not.toContain('Secret');
        await hook.unmount();
    });

    it('is run by the app start, after the publisher names are loaded', async () => {
        // On disk: a star by name only, and the names that give it its publisher.
        await hydratePublisherSourceNames();
        rememberPublisherSourceNames('pub-x', ['Daily X']);
        await persistPublisherSourceNames();
        __clearPublisherSourceNames();
        await star('Daily X');
        (expoRouter as unknown as { useNavigationContainerRef: () => unknown }).useNavigationContainerRef = () => ({
            isReady: () => false,
        });

        // The real boot and hydrate; the scheduler's own runs are not under test and outlive the file.
        jest.spyOn(AppScheduler, 'init').mockResolvedValue(undefined);
        const hydrated = jest.spyOn(AppScheduler, 'onStoresHydrated').mockImplementation(() => undefined);
        jest.spyOn(inferenceQueue, 'start').mockResolvedValue(undefined);
        let loadNames!: () => void;
        const namesHeld = new Promise<void>((r) => (loadNames = r));
        const realHydrate = publisherNames.hydratePublisherSourceNames;
        const hydrate = jest.spyOn(publisherNames, 'hydratePublisherSourceNames').mockImplementation(async () => {
            await namesHeld;
            await realHydrate();
        });

        const root = await renderHook(() => useAppRoot());
        await flush();
        expect(await stored()).toBeNull(); // the names are still loading
        await act(async () => loadNames());
        await waitFor(async () => expect(await stored()).toEqual([{ publisherId: 'pub-x', rawName: 'Daily X', countryCode: null }]));
        await waitFor(() => expect(hydrated).toHaveBeenCalled());
        expect(hydrate).toHaveBeenCalledTimes(1);
        await root.unmount();
        await flush();
        jest.restoreAllMocks();
    });

    it('stores nothing when the stars cannot be read', async () => {
        await starKnown('Alpha');
        const read = jest.spyOn(prefService, 'getActive').mockRejectedValueOnce(new Error('disk'));
        await ensurePublicationTabs();
        read.mockRestore();
        expect(await stored()).toBeNull();
        await ensurePublicationTabs();
        expect(await storedNames()).toEqual(['Alpha']);
    });

    it('keeps the tab of a publication that is Subscribed and Not preferred', async () => {
        await subscribe('pub-Delta', 'Delta');
        await hide('Delta');
        await ensurePublicationTabs();
        expect(await storedNames()).toEqual(['Delta']);
    });
});

describe('a star with no known publisher', () => {
    it('keeps it by name, shows it once the name is known, and only once under two names', async () => {
        await hydratePublisherSourceNames();
        await star('Daily X');
        await star('X Online');
        await ensurePublicationTabs();
        expect((await stored())!.map((e) => e.publisherId)).toEqual([null, null]);

        const { names, hook } = await tabs();
        await act(async () => {});
        expect(names()).toEqual([]);

        await act(async () => {
            rememberPublisherSourceNames('pub-x', ['Daily X', 'X Online']);
            await persistPublisherSourceNames();
        });
        await waitFor(() => expect(names()).toEqual(['Daily X']));
        expect(hook.result.current?.[0]).toMatchObject({ publisherId: 'pub-x', sourceNames: ['Daily X', 'X Online'] });

        await expect(addPublicationTab({ publisherId: 'pub-x', rawName: 'Daily X' })).resolves.toBe(false);
        await expect(removePublicationTab('pub-x')).resolves.toBe(true);
        expect(await stored()).toEqual([]);
        await hook.unmount();
    });

    it('gives the kept name its id when the reader adds that publication', async () => {
        await star('Daily X');
        await expect(addPublicationTab({ publisherId: 'pub-x', rawName: 'Daily X' })).resolves.toBe(true);
        expect(await stored()).toEqual([{ publisherId: 'pub-x', rawName: 'Daily X', countryCode: null }]);
    });
});

describe('adding and removing', () => {
    it('moves first, keeps the order, and loses neither of two quick taps', async () => {
        await starKnown('Alpha');
        const added = await Promise.all([addPublicationTab(mine('Bravo')), addPublicationTab(mine('Charlie'))]);
        expect(added).toEqual([true, true]);
        await expect(addPublicationTab(mine('Bravo'))).resolves.toBe(false);
        expect(await storedNames()).toEqual(['Alpha', 'Bravo', 'Charlie']);
        await Promise.all([removePublicationTab('pub-Alpha'), removePublicationTab('pub-Charlie')]);
        expect(await storedNames()).toEqual(['Bravo']);
        await expect(removePublicationTab('pub-Alpha')).resolves.toBe(false);
    });

    it('never writes stars, subscriptions or the World page rows', async () => {
        await starKnown('Alpha');
        await subscribe('pub-Delta', 'Delta');
        await setSetting('nav_order_world', '["world"]');
        const before = await others();
        await addPublicationTab(mine('Bravo'));
        await removePublicationTab('pub-Delta');
        expect(await others()).toEqual(before);
    });

    it('throws when not saved, with no publication name in the error', async () => {
        await ensurePublicationTabs();
        const write = jest.spyOn(database, 'write').mockRejectedValue(new Error('Bravo: disk full'));
        const error = await addPublicationTab(mine('Bravo')).then(() => null, (e: Error) => e);
        write.mockRestore();
        expect(error).toBeInstanceOf(Error);
        expect(String(error!.message) + error!.stack).not.toContain('Bravo: disk');
    });

    it('is null until the row is read', async () => {
        const seen: unknown[] = [];
        const hook = await renderHook(() => {
            const list = usePublicationTabs();
            seen.push(list);
            return list;
        });
        expect(seen[0]).toBeNull();
        await waitFor(() => expect(hook.result.current).toEqual([]));
        await hook.unmount();
    });

    it('shows the row live', async () => {
        await ensurePublicationTabs();
        const { names, hook } = await tabs();
        await act(async () => {
            await addPublicationTab(mine('Bravo'));
        });
        await waitFor(() => expect(names()).toEqual(['Bravo']));
        await hook.unmount();
    });
});

describe('a wipe', () => {
    afterEach(flush);

    it('during the move leaves no tab of the old account', async () => {
        await starKnown('Alpha');
        const real = prefService.getActive;
        let release!: () => void;
        let reading!: () => void;
        const held = new Promise<void>((r) => (release = r));
        const read = new Promise<void>((r) => (reading = r));
        const spy = jest.spyOn(prefService, 'getActive').mockImplementationOnce(async () => {
            const rows = await real();
            reading();
            await held;
            return rows;
        });

        const move = ensurePublicationTabs();
        await read;
        const wipe = clearAllStores();
        await waitFor(async () => expect(await rawRows('publication_preferences')).toEqual([]));
        release();
        await Promise.all([move, wipe]);
        spy.mockRestore();

        expect(await stored()).toEqual([]);
    });

    it('leaves an empty list, so a star then add is a new tab', async () => {
        await clearAllStores();
        await starKnown('Bravo');
        await expect(addPublicationTab(mine('Bravo'))).resolves.toBe(true);
        expect(await storedNames()).toEqual(['Bravo']);
    });
});

describe('restore', () => {
    it('of a backup without the row makes the restored stars tabs', async () => {
        await starKnown('Alpha');
        const { blob } = await exportDevice();
        await ensurePublicationTabs();
        await removePublicationTab('pub-Alpha');
        await addPublicationTab(mine('Zulu'));

        await importInto(blob);
        expect(await stored()).toBeNull();
        await ensurePublicationTabs();
        expect(await storedNames()).toEqual(['Alpha']);
    });

    it('of a backup with the row brings its list, not the stars', async () => {
        await starKnown('Alpha');
        await ensurePublicationTabs();
        await removePublicationTab('pub-Alpha');
        await addPublicationTab(mine('Bravo'));
        const { blob } = await exportDevice();
        await addPublicationTab(mine('Zulu'));

        await importInto(blob);
        await ensurePublicationTabs();
        expect(await storedNames()).toEqual(['Bravo']);
    });
});

describe('a paired pod', () => {
    const local = { schemaVersion: appSchema.version, registry: COMMAND_REGISTRY_VERSION };
    const podSnapshot = () => buildSnapshot({ registry: COMMAND_REGISTRY_VERSION, hashes: {} });

    it('that refuses the write leaves today tabs on screen, and the next launch moves them', async () => {
        await starKnown('Alpha');
        host.podCommand = async () => {
            throw new Error('refused: Alpha');
        };
        await ensurePublicationTabs();
        expect(await stored()).toBeNull();
        expect(reports).toHaveBeenCalledTimes(1);
        expect(reported()).not.toContain('Alpha');
        const { names, hook } = await tabs();
        await waitFor(() => expect(names()).toEqual(['Alpha']));

        delete host.podCommand;
        await act(async () => {
            await ensurePublicationTabs();
        });
        expect(await storedNames()).toEqual(['Alpha']);
        await hook.unmount();
    });

    it('on an older version serves the row back unchanged', async () => {
        await starKnown('Alpha');
        await ensurePublicationTabs();
        const value = await getSetting(KEY);
        const snapshot = await podSnapshot();
        await deleteSetting(KEY);
        await applySnapshot(snapshot, { local });
        expect(await getSetting(KEY)).toBe(value);
    });

    it('without the row gives the phone tabs seeded from the pod stars', async () => {
        await starKnown('Alpha');
        const snapshot = await podSnapshot();
        await setSetting(KEY, JSON.stringify([mine('Phone Only')]));

        await applySnapshot(snapshot, { local, erase: {} });
        expect(await stored()).toBeNull();
        await ensurePublicationTabs();
        expect(await storedNames()).toEqual(['Alpha']);
    });
});

it('a tab kept by name takes the id once known, and survives the source names changing', async () => {
    await setSetting(KEY, JSON.stringify([{ publisherId: null, rawName: 'Alpha', countryCode: null }]));
    rememberPublisherSourceNames('pub-Alpha', ['Alpha']);
    await ensurePublicationTabs();
    expect((await stored())?.[0].publisherId).toBe('pub-Alpha');
    rememberPublisherSourceNames('pub-Alpha', ['Alpha Renamed']);
    const { names, hook } = await tabs();
    await waitFor(() => expect(names()).toEqual(['Alpha']));
    await hook.unmount();
});

it('the reset after a wipe stays on the phone: a paired pod is never written', async () => {
    const sent = jest.fn(async () => ({}));
    host.podCommand = sent;
    // The control: an ordinary write does go to the pod.
    await setSetting(KEY, '[]');
    expect(sent).toHaveBeenCalled();
    sent.mockClear();
    await resetPublicationTabs();
    expect(sent).not.toHaveBeenCalled();
});

// unsafeResetDatabase() keeps a live query's old records and never sends it another one.
describe('an Explore that stays mounted across a wipe', () => {
    const useFocusEffect = expoRouter.useFocusEffect as unknown as jest.Mock;
    beforeEach(() => {
        useFocusEffect.mockImplementation((cb: () => void | (() => void)) => React.useEffect(cb, [cb]));
    });
    afterEach(() => {
        useFocusEffect.mockReset();
    });

    it('shows nothing of the old account, and follows the new one', async () => {
        await starKnown('Alpha');
        await hide('Echo');
        await ensurePublicationTabs();
        await upsertLocation({ countryCode: 'DE' });
        await addBrowsePlace({ countryCode: 'NL', region: null, city: 'Deventer', normalized: 'deventer' });
        const hook = await renderHook(() => useExplorePages());
        const ids = () => hook.result.current.pages.map((p) => p.id as string);
        await waitFor(() => expect(ids()).toHaveLength(4));
        expect(hook.result.current.muted.size).toBeGreaterThan(0);

        await act(async () => {
            await clearAllStores();
        });

        await waitFor(() => expect(ids()).toEqual(['world']), { timeout: 2000 });
        expect(hook.result.current.places).toEqual([]);
        expect(hook.result.current.muted.size).toBe(0);

        await act(async () => {
            await upsertLocation({ countryCode: 'FR' });
            await hide('Foxtrot');
            await addPublicationTab({ publisherId: 'pub-Golf', rawName: 'Golf', countryCode: null });
        });
        await waitFor(() => expect(ids()).toEqual(['world', 'country:FR', 'pub:pub-Golf']));
        expect(hook.result.current.muted.size).toBeGreaterThan(0);
        await hook.unmount();
    });
});
