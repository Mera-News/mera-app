// The setup tabs at their seam: the real location, browse, preference and order rows on the in-memory
// database; the publisher catalogue faked at GraphQL.
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { HttpResponse, http } from 'msw';
import React from 'react';
import * as expoRouter from 'expo-router';

import { useExplorePages } from '@/components/custom/explore/use-explore-pages';
import { useSetupTabs } from '@/components/custom/onboarding/flow/setup-tabs';
import { followWithTab } from '@/components/custom/publication-preferences/follow-publication';
import * as tabService from '@/lib/explore/publication-tabs';
import { getPreferenceKind, setPreferenceKind } from '@/lib/database/services/publication-preference-service';
import { getAll as getAllLocations, upsertLocation } from '@/lib/database/services/location-service';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { rememberPublisherSourceNames, resetPublisherSourceNames } from '@/lib/database/services/publisher-source-names';
import { addBrowseCountry, getBrowseCountries } from '@/lib/explore/browse-countries';
import { addSuppressedScopeId, getSuppressedScopeIds } from '@/lib/explore/suppressed-scopes';
import { loadPageOrders, resetPageOrders, usePageOrderStore } from '@/lib/navigation/page-order';
import { useOnboardingCounts } from '@/lib/onboarding-data/progress';
import { toastManager } from '@/lib/toast-manager';
import { commitFactChoices } from '@/lib/chat-tools/fact-commit';
import { deleteFact, getFacts } from '@/lib/database/services/fact-service';
import { saveCountryFact, saveOnboardingCountry } from '@/lib/onboarding-data/answers';
import { countryFactStatement } from '@/lib/onboarding-data/progress';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { initI18nEn, mockGql, server } from '@/test/helpers';
import { quietLogger, settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('@/lib/onboarding-data/background', () => ({ kickOnboardingFeedSync: jest.fn(), startOnboardingBackgroundWork: jest.fn() }));

const useFocusEffect = expoRouter.useFocusEffect as unknown as jest.Mock;
const PUB = { publisherId: 'pub-zz', rawName: 'Zzmarker Gazette', countryCode: 'NLD' };
const catalogue = () =>
    server.use(
        mockGql('PublicationSourcesForNewsPublisher', {
            publicationSourcesForNewsPublisher: {
                __typename: 'PublicationSourcesForPublisherResponse',
                publicationSources: [{ __typename: 'PublicationSource', _id: 's1', publication_name: 'Zzmarker Gazette' }],
            },
        }),
    );

let logs: ReturnType<typeof quietLogger>;
let toast: jest.SpyInstance;
beforeAll(initI18nEn);
beforeEach(() => {
    useFocusEffect.mockImplementation((cb: () => void | (() => void)) => React.useEffect(cb, [cb]));
    logs = quietLogger();
    toast = jest.spyOn(toastManager, 'showInfo').mockImplementation(() => {});
    resetPublisherSourceNames();
    catalogue();
});
afterEach(async () => {
    await settleWrites();
    logs.restore();
    toast.mockRestore();
    resetPageOrders();
});
afterAll(() => useFocusEffect.mockReset());

const renders: string[][] = [];
async function mount() {
    renders.length = 0;
    const hook = await renderHook(() => {
        const tabs = useSetupTabs();
        renders.push(tabs.pages.map((p) => p.id));
        return { tabs, explore: useExplorePages(), counts: useOnboardingCounts() };
    });
    await waitFor(() => expect(hook.result.current.tabs.loaded).toBe(true));
    return hook;
}
type Hook = Awaited<ReturnType<typeof mount>>;
const ids = (h: Hook) => h.result.current.tabs.pages.map((p) => p.id);
const active = (h: Hook) => h.result.current.tabs.activeId;
const run = async <T,>(fn: () => Promise<T>): Promise<T> => {
    let out!: T;
    await act(async () => {
        out = await fn();
    });
    return out;
};
const home = (h: Hook, c: string) => run(() => h.result.current.tabs.addCountry(c));
const remove = (h: Hook, id: Parameters<Hook['result']['current']['tabs']['remove']>[0]) => run(() => h.result.current.tabs.remove(id));
const expectIds = (h: Hook, want: string[]) => waitFor(() => expect(ids(h)).toEqual(want));
const homeRows = async () => (await getAllLocations()).map((l) => l.countryCode);

it('the answer, then a publication: World, the country, the publication, the last one open, Explore agrees', async () => {
    const h = await mount();
    expect(ids(h)).toEqual(['world']);
    expect(active(h)).toBe('world');
    await home(h, 'nl');
    await run(() => h.result.current.tabs.addPublication(PUB));
    const want = ['world', 'country:NL', 'pub:pub-zz'];
    await expectIds(h, want);
    expect(active(h)).toBe('pub:pub-zz');
    await waitFor(() => expect(h.result.current.explore.pages.map((p) => p.id)).toEqual(want));
    expect(JSON.parse((await getSetting('nav_order_world'))!)).toEqual(want);
});

const star = () => getPreferenceKind('Zzmarker Gazette');
const tabRow = async () => (await getSetting('explore_publications')) ?? '[]';

it('picking a publication sets the star and the tab, and × takes back both', async () => {
    const h = await mount();
    expect(await run(() => h.result.current.tabs.addPublication(PUB))).toBe(true);
    await expectIds(h, ['world', 'pub:pub-zz']);
    expect(await star()).toBe('boost');
    expect(await tabRow()).toContain('pub-zz');
    await remove(h, 'pub:pub-zz');
    await expectIds(h, ['world']);
    expect(await star()).toBe('none');
    expect(await tabRow()).not.toContain('pub-zz');
});

it('a tab that cannot be saved: false, and no star is left', async () => {
    const fail = jest.spyOn(tabService, 'addPublicationTab').mockRejectedValueOnce(new Error('not saved'));
    const h = await mount();
    expect(await run(() => h.result.current.tabs.addPublication(PUB))).toBe(false);
    await expectIds(h, ['world']);
    expect(await star()).toBe('none');
    expect(toast).toHaveBeenCalledWith("Couldn't save that. Try again.");
    fail.mockRestore();
});

it('× that cannot save the tabs keeps both the tab and the star', async () => {
    const h = await mount();
    await run(() => h.result.current.tabs.addPublication(PUB));
    const fail = jest.spyOn(tabService, 'removePublicationTab').mockRejectedValueOnce(new Error('not saved'));
    await remove(h, 'pub:pub-zz');
    await expectIds(h, ['world', 'pub:pub-zz']);
    expect(await star()).toBe('boost');
    fail.mockRestore();
});

it('tabs and their order from before the tabs were stored stay', async () => {
    rememberPublisherSourceNames('pub-aa', ['Alpha']);
    rememberPublisherSourceNames('pub-bb', ['Bravo']);
    await setPreferenceKind('Alpha', 'boost');
    await setPreferenceKind('Bravo', 'boost');
    await setSetting('nav_order_world', JSON.stringify(['pub:pub-bb', 'pub:pub-aa', 'world']));
    await loadPageOrders();
    const seen: string[][] = [];
    const explore = await renderHook(() => {
        const e = useExplorePages();
        if (e.loaded) seen.push(e.pages.map((p) => p.id));
    });
    await waitFor(() => expect(seen.length).toBeGreaterThan(0));
    // Never "loaded" before the tabs are read.
    for (const pages of seen) expect(pages).toEqual(['pub:pub-bb', 'pub:pub-aa', 'world']);
    await explore.unmount();
});

it('writes the order before the data: a new tab never shows elsewhere first', async () => {
    await addBrowseCountry('FR');
    const h = await mount();
    await run(() => h.result.current.tabs.addPublication(PUB));
    await expectIds(h, ['world', 'country:FR', 'pub:pub-zz']);
    await home(h, 'DE');
    await expectIds(h, ['world', 'country:FR', 'country:DE', 'pub:pub-zz']);
    for (const r of renders.filter((x) => x.includes('country:DE'))) expect(r.indexOf('country:DE')).toBe(2);
});

it('a publication while offline: no tab, the old order, the toast', async () => {
    server.use(http.post('*/graphql', () => HttpResponse.error()));
    const h = await mount();
    await home(h, 'NL');
    const before = usePageOrderStore.getState().stored;
    expect(await run(() => h.result.current.tabs.addPublication(PUB))).toBe(false);
    await expectIds(h, ['world', 'country:NL']);
    expect(usePageOrderStore.getState().stored).toEqual(before);
    expect(active(h)).toBe('country:NL');
    expect(toast).toHaveBeenCalledWith("Couldn't save that. Try again.");
});

it('× on the home takes the row and the tab, and it can be added again', async () => {
    const h = await mount();
    await home(h, 'NL');
    await waitFor(() => expect(h.result.current.counts?.country).toBe('NL'));
    await remove(h, 'country:NL');
    await expectIds(h, ['world']);
    await waitFor(() => expect(h.result.current.counts?.country).toBeNull());
    expect(await homeRows()).toEqual([]);
    expect(await getSuppressedScopeIds()).toEqual([]);
    await home(h, 'NL');
    await expectIds(h, ['world', 'country:NL']);
    await waitFor(() => expect(h.result.current.counts?.country).toBe('NL'));
});

it('× on the home that is the phone’s own country removes it, and a browse row under it', async () => {
    jest.requireMock('expo-localization').getLocales.mockReturnValueOnce([{ regionCode: 'NL', languageCode: 'en' }]);
    await addBrowseCountry('NL');
    const h = await mount();
    await remove(h, 'country:NL');
    await home(h, 'NL');
    await expectIds(h, ['world', 'country:NL']);
});

/** Countries already there, as added in Explore. */
const seeded = async (...codes: string[]) => {
    for (const c of codes) await addBrowseCountry(c);
    await setSetting('nav_order_world', JSON.stringify(['world', ...codes.map((c) => `country:${c}`)]));
    await loadPageOrders();
};

it('× on the open middle tab opens the one that takes its place; on a closed one changes nothing', async () => {
    await seeded('FR', 'DE', 'NL');
    const h = await mount();
    await expectIds(h, ['world', 'country:FR', 'country:DE', 'country:NL']);
    await act(async () => h.result.current.tabs.open('country:DE'));
    await remove(h, 'country:DE');
    expect(active(h)).toBe('country:NL');
    await remove(h, 'country:FR');
    expect(active(h)).toBe('country:NL');
    await home(h, 'BE');
    await remove(h, 'country:BE');
    expect(active(h)).toBe('country:NL');
    await remove(h, 'country:NL');
    expect(active(h)).toBe('world');
    await remove(h, 'world');
    expect(ids(h)).toContain('world');
});

it('a changed answer takes the old tab, unless that country was also added in Explore', async () => {
    const h = await mount();
    await home(h, 'NL');
    await home(h, 'DE');
    await expectIds(h, ['world', 'country:DE']);
    await h.unmount();
    await settleWrites();
    await addBrowseCountry('DE');
    const again = await mount();
    await home(again, 'FR');
    await expectIds(again, ['world', 'country:FR', 'country:DE']);
});

it('an answer that already has a tab stays where it is and opens', async () => {
    await seeded('NL', 'DE');
    const h = await mount();
    await home(h, 'NL');
    await expectIds(h, ['world', 'country:NL', 'country:DE']);
    expect(active(h)).toBe('country:NL');
});

it('a home hidden before comes back', async () => {
    await addSuppressedScopeId('country:NLD');
    const h = await mount();
    await home(h, 'NL');
    await expectIds(h, ['world', 'country:NL']);
    await waitFor(() => expect(h.result.current.explore.pages.map((p) => p.id)).toEqual(['world', 'country:NL']));
    expect(await getSuppressedScopeIds()).toEqual([]);
    expect(await getBrowseCountries()).toEqual([]);
});

it('two adds in one tick both land, the later one open', async () => {
    const h = await mount();
    await run(async () => {
        const tabs = h.result.current.tabs;
        await Promise.all([tabs.addCountry('DE'), tabs.addPublication(PUB)]);
    });
    await expectIds(h, ['world', 'country:DE', 'pub:pub-zz']);
    expect(active(h)).toBe('pub:pub-zz');
});

it('an order an older setup wrote, World last, is kept; new tabs join their kind', async () => {
    await saveOnboardingCountry('NL');
    await addBrowseCountry('DE');
    const old = ['country:NL', 'country:DE', 'world'];
    await setSetting('nav_order_world', JSON.stringify(old));
    await loadPageOrders();
    const h = await mount();
    await expectIds(h, old);
    await settleWrites();
    expect(JSON.parse((await getSetting('nav_order_world'))!)).toEqual(old);
    await run(() => h.result.current.tabs.addPublication(PUB));
    await expectIds(h, [...old, 'pub:pub-zz']);
    // The changed answer takes the old one's place.
    await home(h, 'FR');
    await expectIds(h, ['country:FR', 'country:DE', 'world', 'pub:pub-zz']);
});

it('a changed answer stands where the old one stood, also twice in one tick', async () => {
    const h = await mount();
    await home(h, 'NL');
    await run(() => h.result.current.tabs.addPublication(PUB));
    await home(h, 'DE');
    await expectIds(h, ['world', 'country:DE', 'pub:pub-zz']);
    await run(async () => {
        const tabs = h.result.current.tabs;
        await Promise.all([tabs.addCountry('FR'), tabs.addCountry('BE')]);
    });
    await expectIds(h, ['world', 'country:BE', 'pub:pub-zz']);
    // The first answer comes back as a new one.
    await home(h, 'NL');
    await expectIds(h, ['world', 'country:NL', 'pub:pub-zz']);
});

it('a publication already there only opens', async () => {
    const h = await mount();
    await run(() => h.result.current.tabs.addPublication(PUB));
    await run(() => h.result.current.tabs.addPublication({ publisherId: 'pub-yy', rawName: 'Yy', countryCode: 'NLD' }));
    await run(() => h.result.current.tabs.addPublication(PUB));
    await expectIds(h, ['world', 'pub:pub-zz', 'pub:pub-yy']);
    expect(active(h)).toBe('pub:pub-zz');
});

it('a tab an add link makes has no stored place and joins the publications', async () => {
    await addBrowseCountry('DE');
    await setSetting('nav_order_world', JSON.stringify(['pub:pub-aa', 'country:DE', 'world']));
    await tabService.addPublicationTab({ publisherId: 'pub-aa', rawName: 'Alpha' });
    await loadPageOrders();
    const h = await mount();
    await run(() => followWithTab(PUB));
    await waitFor(() => expect(h.result.current.explore.pages.map((p) => p.id)).toEqual(['pub:pub-aa', 'pub:pub-zz', 'country:DE', 'world']));
});

it('a relaunch shows the same tabs with the first one open', async () => {
    const h = await mount();
    await home(h, 'NL');
    await run(() => h.result.current.tabs.addPublication(PUB));
    await act(async () => h.result.current.tabs.open('world'));
    await h.unmount();
    await settleWrites();
    resetPageOrders();
    await loadPageOrders();
    const again = await mount();
    await expectIds(again, ['world', 'country:NL', 'pub:pub-zz']);
    expect(active(again)).toBe('world');
});

it('logs and breadcrumbs never hold the country or the publication', async () => {
    server.use(http.post('*/graphql', () => HttpResponse.error()));
    const h = await mount();
    await home(h, 'NL');
    await run(() => h.result.current.tabs.addPublication(PUB));
    await remove(h, 'country:NL');
    // The client's publisher-sources service reports the publisher id itself; not this hook's line.
    const said = JSON.stringify(
        [...logs.captureException.mock.calls, ...logs.addBreadcrumb.mock.calls].filter(
            (call) => (call[1] as { tags?: { service?: string } } | undefined)?.tags?.service !== 'publisher-sources',
        ),
    );
    expect(said).not.toMatch(/Zzmarker|pub-zz|country:NL|NLD/);
});

// Setup's answer is news only; an older build's was a home, with its fact.
describe('the home fact', () => {
    const statements = async () => (await getFacts()).map((f) => f.statement);
    const OWN = 'Lives in Utrecht, Netherlands';
    const writeOwn = () =>
        commitFactChoices([{ statement: OWN, questionnaire: { attribute: 'location' }, skillId: 'topics/residence' }]);
    beforeEach(() => useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: true }));
    afterEach(async () => {
        useSubscriptionStore.getState().reset();
        for (const f of await getFacts()) await deleteFact(f.id);
    });

    it('is never written by the answer, and the reader’s own stays through a change and ×', async () => {
        const h = await mount();
        await home(h, 'NL');
        await run(() => saveCountryFact());
        expect(await statements()).toEqual([]);
        await run(writeOwn);
        await home(h, 'DE');
        await remove(h, 'country:DE');
        expect(await statements()).toEqual([OWN]);
    });

    it('× on an older build’s answer takes its tab and keeps the home', async () => {
        await upsertLocation({ countryCode: 'NL', role: 'home', provenance: 'user' });
        await saveCountryFact('NL');
        const h = await mount();
        await remove(h, 'country:NL');
        await expectIds(h, ['world']);
        expect(await statements()).toEqual([countryFactStatement('NL')]);
        expect(await homeRows()).toEqual(['NL']);
    });

    it('an older home row leaves no tab once another country is answered, and is kept', async () => {
        await upsertLocation({ countryCode: 'NL', role: 'home', provenance: 'user' });
        const h = await mount();
        await expectIds(h, ['world', 'country:NL']);
        await home(h, 'DE');
        await expectIds(h, ['world', 'country:DE']);
        expect((await homeRows()).sort()).toEqual(['DE', 'NL']);
    });
});
