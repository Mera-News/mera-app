// The three setup questions at their seam: the real steps over a fake SetupTabs; publishers faked at GraphQL.
import React, { useEffect, useState } from 'react';
import { Dimensions, Keyboard, TextInput } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { HttpResponse, graphql, http, delay } from 'msw';

import { createBackRegistry, OnboardingBackContext } from '@/components/custom/onboarding/flow/back';
import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import type { SetupTabs } from '@/components/custom/onboarding/flow/setup-tabs';
import PlaceStep from '@/components/custom/onboarding/steps/PlaceStep';
import TrustStep from '@/components/custom/onboarding/steps/TrustStep';
import logger from '@/lib/logger';
import { useNetworkStore } from '@/lib/stores/network-store';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn, mockGql, server } from '@/test/helpers';

let mockRegion: string | null = 'NL';
jest.mock('expo-localization', () => ({
    ...jest.requireActual('expo-localization'),
    getLocales: () => [{ regionCode: mockRegion, languageTag: 'en-NL' }],
}));
let mockMotion = true;
jest.mock('@/lib/motion-gate', () => ({ ...jest.requireActual('@/lib/motion-gate'), useMotionAllowed: () => mockMotion }));

const registry = createBackRegistry();
let action: ContinueAction | null = null;
const continueRegistry = { set: (next: ContinueAction | null) => { action = next; } };
const addCountry = jest.fn(async (_c: string, _o: { home: boolean }) => true);
const addPublication = jest.fn(async (_p: unknown) => true);
const openTab = jest.fn();
const COUNTS = { country: null, follows: 0, facts: 0, sources: 0 };
let dropTab: (id: string) => void = () => {};

/** A SetupTabs that keeps its tab ids in state, newest first. */
function Host({ initial = [], children }: { initial?: string[]; children: (tabs: SetupTabs) => React.ReactElement }) {
    const [ids, setIds] = useState<string[]>(initial);
    useEffect(() => {
        dropTab = (id) => setIds((now) => now.filter((x) => x !== id));
    }, []);
    const put = (id: string) => setIds((now) => [id, ...now.filter((x) => x !== id)]);
    const tabs = {
        pages: ['world', ...ids].map((id) => ({ id, kind: id.startsWith('country:') ? 'country' : id === 'world' ? 'world' : 'publication' })),
        activeId: ids[0] ?? 'world',
        countries: [],
        loaded: true,
        open: openTab,
        addCountry: async (c: string) => {
            const ok = await (addCountry as jest.Mock)(c);
            if (ok) put(`country:${c}`);
            return ok;
        },
        addPublication: async (p: { publisherId: string }) => {
            put(`pub:${p.publisherId}`);
            return addPublication(p);
        },
        remove: async () => {},
    } as unknown as SetupTabs;
    return children(tabs);
}

const wrap = (ui: React.ReactElement) =>
    render(
        <ContinueContext.Provider value={continueRegistry}>
            <OnboardingBackContext.Provider value={registry}>{ui}</OnboardingBackContext.Provider>
        </ContinueContext.Provider>,
    );
const onDone = jest.fn();
const place = ({ initial, newsSettled = true, counts = COUNTS }: { initial?: string[]; newsSettled?: boolean; counts?: typeof COUNTS | { country: string; follows: number; facts: number; sources: number } } = {}) =>
    wrap(<Host initial={initial}>{(tabs) => <PlaceStep tabs={tabs} counts={counts} onDone={onDone} newsSettled={newsSettled} />}</Host>);
const trust = (initial = ['country:NL']) =>
    wrap(<Host initial={initial}>{(tabs) => <TrustStep tabs={tabs} counts={{ ...COUNTS, country: 'NL' }} onDone={onDone} />}</Host>);

const layout = (id: string) => fireEvent(screen.getByTestId(id), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 100 } } });
const type = (id: string, text: string) => fireEvent.changeText(screen.getByTestId(id), text);
const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const flat = (id: string) => Object.assign({}, ...[screen.getByTestId(id).props.style].flat(5));

async function open(prefix: string, text?: string) {
    await layout(`${prefix}-question`);
    await fireEvent(screen.getByTestId(`${prefix}-field-input`), 'focus');
    if (text !== undefined) await type(`${prefix}-field-input`, text);
}

beforeAll(initI18nEn);
beforeEach(() => {
    action = null;
    mockMotion = true;
    onDone.mockClear();
    addCountry.mockClear();
    addCountry.mockImplementation(async () => true);
    addPublication.mockClear();
});

describe('Where do you want news from?', () => {
    it('type, pick: the home is added, the blank shows it, Continue waits for the news', async () => {
        const view = await place({ newsSettled: false });
        await open('onboarding-country', 'germ');
        expect(action).toBeNull();
        await fireEvent.press(screen.getByTestId('onboarding-country-DE'));
        expect(addCountry).toHaveBeenCalledWith('DE');
        expect(screen.getByLabelText('Where do you want news from? Germany')).toBeTruthy();
        expect(screen.queryByTestId('onboarding-country-list')).toBeNull();
        expect(action).toBeNull();
        await view.unmount();
        await place({ initial: ['country:DE'], counts: { ...COUNTS, country: 'DE' } });
        action!.onPress();
        expect(onDone).toHaveBeenCalled();
    });

    it('focused and empty offers the phone’s own country; not saved keeps the words', async () => {
        const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
        await place();
        await open('onboarding-country');
        expect(screen.getByTestId('onboarding-country-NL')).toBeTruthy();
        addCountry.mockImplementationOnce(async () => false);
        await type('onboarding-country-field-input', 'germ');
        await fireEvent.press(screen.getByTestId('onboarding-country-DE'));
        expect(error).toHaveBeenCalledWith("Couldn't save your country. Try again.", '');
        expect(screen.getByTestId('onboarding-country-field-input').props.value).toBe('germ');
        error.mockRestore();
    });

    it('tapping the answer edits it; another tab’s country may become the answer; leaving brings it back', async () => {
        await place({ initial: ['country:DE', 'country:NL'], counts: { ...COUNTS, country: 'NL' } });
        await fireEvent.press(screen.getByTestId('onboarding-country-statement'));
        await open('onboarding-country', 'neth');
        expect(screen.getByTestId('onboarding-country-NL')).toBeTruthy();
        await fireEvent(screen.getByTestId('onboarding-country-field-input'), 'blur');
        expect(screen.getByLabelText('Where do you want news from? the Netherlands')).toBeTruthy();
        await fireEvent.press(screen.getByTestId('onboarding-country-statement'));
        await open('onboarding-country', 'germ');
        await fireEvent.press(screen.getByTestId('onboarding-country-DE'));
        expect(addCountry).toHaveBeenCalledWith('DE');
        expect(screen.getByLabelText('Where do you want news from? Germany')).toBeTruthy();
    });

    it('the home removed by its × empties the blank', async () => {
        await place();
        await open('onboarding-country', 'germ');
        await fireEvent.press(screen.getByTestId('onboarding-country-DE'));
        await act(async () => dropTab('country:DE'));
        expect(screen.getByTestId('onboarding-country-field-input').props.value).toBe('');
    });
});

describe('typing what already has a tab', () => {
    it('a publication is shown, and picking it opens the tab without writing', async () => {
        catalogue();
        await trust(['pub:p-alpha', 'country:NL']);
        await open('onboarding-trust', 'alpha');
        await fireEvent.press(await screen.findByTestId('onboarding-trust-0', undefined, { timeout: 4000 }));
        expect(openTab).toHaveBeenCalledWith('pub:p-alpha');
        expect(addPublication).not.toHaveBeenCalled();
    });
});

describe('editing the answer', () => {
    it('when it is the phone’s own country, Back cancels the edit', async () => {
        await place({ initial: ['country:NL'], counts: { ...COUNTS, country: 'NL' } });
        await fireEvent.press(screen.getByTestId('onboarding-country-statement'));
        await open('onboarding-country');
        let closed = false;
        await act(async () => { closed = registry.closeTop(); });
        expect(closed).toBe(true);
        expect(screen.getByTestId('onboarding-country-statement')).toBeTruthy();
    });

    it('the answer comes with a Continue; editing drops it', async () => {
        await place({ initial: ['country:NL'], counts: { ...COUNTS, country: 'NL' } });
        expect(action?.enabled).toBe(true);
        await fireEvent.press(screen.getByTestId('onboarding-country-statement'));
        await open('onboarding-country', 'germ');
        expect(action).toBeNull();
    });
});

describe('the country blank', () => {
    it('a check stands beside the blank and picks what Return would', async () => {
        await place();
        await open('onboarding-country', 'germany');
        await fireEvent.press(screen.getByTestId('onboarding-country-field-check'));
        await waitFor(() => expect(addCountry).toHaveBeenCalledWith('DE'));
    });

    it('puts the phone’s region first among matches', async () => {
        await place();
        await open('onboarding-country', 'ne');
        expect(screen.getAllByTestId(/^onboarding-country-[A-Z]{2}$/)[0].props.testID).toBe('onboarding-country-NL');
    });

    it('a typo with no match says so', async () => {
        await place();
        server.use(graphql.query('PlaceSearch', () => HttpResponse.json({ data: { placeSearch: [] } })));
        await open('onboarding-country', 'zzzzqq');
        // With town tabs on the line waits for the town search.
        await waitFor(() => expect(screen.getByText('No place found')).toBeTruthy());
        // The question takes a town too, and its field says so.
        expect(screen.getByLabelText(/City, town or village/)).toBeTruthy();
    });
});

describe('the first page at rest', () => {
    it('does not open the keyboard by itself', async () => {
        const focus = jest.spyOn(TextInput.prototype, 'focus');
        await place();
        await wait(400);
        expect(focus).not.toHaveBeenCalled();
        expect(screen.getByTestId('onboarding-country-field-input').props.autoFocus).toBeFalsy();
    });

    it('the answer stays on its underlined blank', async () => {
        await place({ initial: ['country:NL'], counts: { ...COUNTS, country: 'NL' } });
        expect(screen.getByLabelText('Where do you want news from? the Netherlands')).toBeTruthy();
        expect(screen.getByText('Where do you want news from?')).toBeTruthy();
        expect(screen.getByText('the Netherlands')).toBeTruthy();
        expect(flat('onboarding-country-answer').borderBottomWidth).toBe(2);
    });
});

describe('offline, then online', () => {
    it('the names still come', async () => {
        useNetworkStore.setState({ isConnected: false });
        server.use(http.post('*/graphql', () => HttpResponse.error()));
        await trust();
        await wait(300);
        server.resetHandlers();
        catalogue();
        await act(async () => useNetworkStore.setState({ isConnected: true }));
        await waitFor(() => expect(screen.queryByTestId('onboarding-trust-hint', hidden)).toBeTruthy(), { timeout: 4000 });
    }, 15000);
});

describe('the country list', () => {
    it('Back closes the list and keeps the words; the next Back is not caught', async () => {
        const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => undefined);
        await place();
        await open('onboarding-country', 'germ');
        let caught = false;
        await act(async () => { caught = registry.closeTop(); });
        expect(caught).toBe(true);
        expect(screen.queryByTestId('onboarding-country-list')).toBeNull();
        expect(screen.getByTestId('onboarding-country-field-input').props.value).toBe('germ');
        expect(registry.closeTop()).toBe(false);
        dismiss.mockRestore();
    });

    it('the list takes no height over the tabs; tight, it is in the flow, as tall as its rows up to two', async () => {
        const window = Dimensions.get('window');
        const view = await place();
        await open('onboarding-country', 'germ');
        expect(flat('onboarding-country-list')).toMatchObject({ position: 'absolute', top: 100, width: 300 });
        await view.unmount();
        Dimensions.set({ window: { ...window, height: 480 } });
        await place();
        await open('onboarding-country', 'germ');
        expect(flat('onboarding-country-list').position).toBeUndefined();
        expect(flat('onboarding-country-list-scroll').maxHeight).toBe(44);
        Dimensions.set({ window });
    });
});

const source = (name: string) => ({ __typename: 'PublicationSource', _id: `s-${name}`, publication_name: name, category: 'news', publication_type: null, categories: [], feed_language_code: 'en', detected_language_code: 'en' });
const publisher = (id: string, name: string) => ({ __typename: 'NewsPublisher', _id: id, name, website_url: null, country_code: 'NLD', subscription_uri: null, publicationSources: [source(name)] });
const hit = (id: string, name: string) => ({ __typename: 'PublisherSearchHit', _id: id, name, website_url: null, country_code: 'IND', country_name: 'India', subscription_uri: null, matchingSources: [] });
const found = (...publishers: unknown[]) => ({ searchPublishers: { __typename: 'PublisherSearchResponse', publishers, pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 20 } } });
const catalogue = () =>
    server.use(mockGql('GetNewsPublishers', { newsPublishers: { __typename: 'NewsPublishersResponse', newsPublishers: [publisher('p-alpha', 'Alpha Post'), publisher('p-daily', 'Daily Alpine')], pageInfo: { __typename: 'CursorPageInfo', endCursor: null, hasNextPage: false, pageSize: 40 } } }));
const hidden = { includeHiddenElements: true };
const shownName = () => screen.queryByTestId('onboarding-trust-hint', hidden)?.props.children;

describe('Publications I read', () => {
    beforeEach(catalogue);

    it('names cycle only while empty and not focused, and are not read out', async () => {
        await trust();
        await waitFor(() => expect(screen.queryByTestId('onboarding-trust-hint', hidden)).toBeTruthy(), { timeout: 4000 });
        expect(screen.queryByTestId('onboarding-trust-hint')).toBeNull();
        expect(shownName()).toBe('Alpha Post');
        await wait(1900);
        expect(shownName()).toBe('Daily Alpine');
        await fireEvent(screen.getByTestId('onboarding-trust-field-input'), 'focus');
        expect(screen.queryByTestId('onboarding-trust-hint', hidden)).toBeNull();
    }, 15000);

    it('without motion the name has no fade', async () => {
        mockMotion = false;
        await trust();
        await waitFor(() => expect(screen.queryByTestId('onboarding-trust-hint', hidden)).toBeTruthy(), { timeout: 4000 });
        expect(screen.getByTestId('onboarding-trust-hint-frame', hidden).props.entering).toBeUndefined();
    });

    it('one letter is local, two ask the server after local ones, a late old answer is ignored', async () => {
        const asked: string[] = [];
        server.use(
            mockGql('SearchPublishers', (v) => {
                asked.push(String(v.query));
                return v.query === 'al' ? found(hit('p-old', 'Al Jazeera')) : found(hit('p-alpha', 'Alpha Post'), hit('p-alps', 'Alps Times'));
            }),
            http.post('*/graphql', async ({ request }) => {
                const body = (await request.clone().json()) as { variables?: { query?: string } };
                if (body.variables?.query === 'al') await delay(600);
                return undefined;
            }),
        );
        await trust(['country:NL']);
        await open('onboarding-trust', 'a');
        await screen.findByTestId('onboarding-trust-0', undefined, { timeout: 4000 });
        await wait(400);
        expect(asked).toEqual([]);
        await type('onboarding-trust-field-input', 'al');
        await wait(400);
        await type('onboarding-trust-field-input', 'alp');
        await wait(900);
        expect(screen.getAllByTestId(/^onboarding-trust-\d+$/).map((r) => r.props.accessibilityLabel)).toEqual([
            'Add Alpha Post to your sources',
            'Add Daily Alpine to your sources',
            'Add Alps Times to your sources',
        ]);
        await fireEvent.press(screen.getByTestId('onboarding-trust-2'));
        expect(addPublication).toHaveBeenCalledWith({ publisherId: 'p-alps', rawName: 'Alps Times', countryCode: 'IND' });
        expect(screen.getByTestId('onboarding-trust-field-input').props.value).toBe('');
        expect(screen.queryByTestId('onboarding-trust-list')).toBeNull();
    }, 20000);

    it('a failed search keeps local rows and offers Try again; typed text is never logged or an id', async () => {
        const logs = (['warn', 'error', 'info', 'debug', 'captureException', 'addBreadcrumb'] as const)
            .filter((m) => typeof (logger as unknown as Record<string, unknown>)[m] === 'function')
            .map((m) => jest.spyOn(logger, m as 'warn').mockImplementation(() => undefined));
        let fail = true;
        server.use(mockGql('SearchPublishers', () => found()));
        server.use(
            http.post('*/graphql', async ({ request }) => {
                const body = (await request.clone().json()) as { operationName?: string };
                return fail && body.operationName === 'SearchPublishers' ? HttpResponse.error() : undefined;
            }),
        );
        await trust();
        await open('onboarding-trust', 'al');
        expect(await screen.findByText('Search is unavailable right now', undefined, { timeout: 5000 })).toBeTruthy();
        expect(screen.getByTestId('onboarding-trust-0')).toBeTruthy();
        fail = false;
        await fireEvent.press(screen.getByTestId('onboarding-trust-retry'));
        await waitFor(() => expect(screen.queryByText('Search is unavailable right now')).toBeNull(), { timeout: 5000 });
        await type('onboarding-trust-field-input', 'Zzmarker');
        expect(await screen.findByText("We don't have this publisher yet", undefined, { timeout: 5000 })).toBeTruthy();
        expect(JSON.stringify(logs.flatMap((l) => l.mock.calls))).not.toContain('Zzmarker');
        const ids = screen.root ? screen.root.queryAll((n) => typeof n.props.testID === 'string').map((n) => n.props.testID) : [];
        expect(ids.join()).not.toContain('Zzmarker');
        logs.forEach((l) => l.mockRestore());
    }, 20000);

    const rowNames = () => screen.queryAllByTestId(/^onboarding-trust-\d+$/).map((r) => r.props.accessibilityLabel);
    const BOTH = ['Add Alpha Post to your sources', 'Add Daily Alpine to your sources'];
    const loaded = () => waitFor(() => expect(screen.queryByTestId('onboarding-trust-hint', hidden)).toBeTruthy(), { timeout: 4000 });

    it('a tap shows the publications before anything is typed, without those that have a tab', async () => {
        await trust(['pub:p-alpha', 'country:NL']);
        await loaded();
        expect(screen.queryByTestId('onboarding-trust-list')).toBeNull();
        await open('onboarding-trust');
        expect(rowNames()).toEqual([BOTH[1]]);
        expect(action).toBeNull();
        await fireEvent.press(screen.getByTestId('onboarding-trust-0'));
        expect(addPublication).toHaveBeenCalledWith({ publisherId: 'p-daily', rawName: 'Daily Alpine', countryCode: 'NLD' });
        expect(screen.queryByTestId('onboarding-trust-list')).toBeNull();
    });

    it('Return with nothing typed closes the list and picks nothing', async () => {
        await trust();
        await loaded();
        await open('onboarding-trust');
        expect(rowNames()).toEqual(BOTH);
        await fireEvent(screen.getByTestId('onboarding-trust-field-input'), 'submitEditing');
        expect(addPublication).not.toHaveBeenCalled();
        expect(screen.queryByTestId('onboarding-trust-list')).toBeNull();
    });

    it('clearing the typed text brings the full list back', async () => {
        server.use(mockGql('SearchPublishers', () => found()));
        await trust();
        await loaded();
        await open('onboarding-trust', 'daily');
        expect(rowNames()).toEqual([BOTH[1]]);
        await type('onboarding-trust-field-input', '');
        expect(rowNames()).toEqual(BOTH);
    });

    it('shows the searching note while the list is on its way', async () => {
        server.use(
            http.post('*/graphql', async () => {
                await delay(500);
                return undefined;
            }),
        );
        await trust();
        await open('onboarding-trust');
        expect(screen.getByTestId('onboarding-trust-list')).toBeTruthy();
        await waitFor(() => expect(rowNames()).toEqual(BOTH), { timeout: 4000 });
    });

    it('a country list that failed says so on a tap, and Try again loads it', async () => {
        let fail = true;
        server.use(
            http.post('*/graphql', async ({ request }) => {
                const body = (await request.clone().json()) as { operationName?: string };
                return fail && /NewsPublishers/.test(body.operationName ?? '') ? HttpResponse.error() : undefined;
            }),
        );
        await trust();
        await wait(300);
        await open('onboarding-trust');
        expect(await screen.findByText('Search is unavailable right now', undefined, { timeout: 4000 })).toBeTruthy();
        fail = false;
        await fireEvent.press(screen.getByTestId('onboarding-trust-retry'));
        await waitFor(() => expect(rowNames()).toEqual(BOTH), { timeout: 4000 });
    }, 15000);

    const noCountry = async (regionCode: string | null) => {
        mockRegion = regionCode;
        await wrap(<Host>{(tabs) => <TrustStep tabs={tabs} counts={COUNTS} onDone={onDone} />}</Host>);
        await wait(300);
        await open('onboarding-trust');
        await wait(100);
        mockRegion = 'NL';
    };

    it('with no country a tap lists those of the phone’s region and adds nothing', async () => {
        await noCountry('NL');
        await waitFor(() => expect(rowNames()).toEqual(BOTH), { timeout: 4000 });
        expect(addPublication).not.toHaveBeenCalled();
        expect(addCountry).not.toHaveBeenCalled();
    });

    it('with no country and no region a tap opens nothing', async () => {
        await noCountry(null);
        expect(screen.queryByTestId('onboarding-trust-list')).toBeNull();
        expect(action).not.toBeNull();
    });
});
