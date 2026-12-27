// The setup facts page at its seam: what opens, a home's topics and news, a typed fact handed in, Back and a
// relaunch. The database, the fact writers, the topics card and the news are real; the model and the topic
// run are faked at their edges.
import React from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { createBackRegistry, OnboardingBackContext } from '@/components/custom/onboarding/flow/back';
import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import { clearSetupFacts, readSetupFacts } from '@/components/custom/onboarding/flow/setup-facts-row';
import SetupFacts from '@/components/custom/onboarding/steps/SetupFacts';
import database from '@/lib/database';
import { addFact, deleteFact, getFacts } from '@/lib/database/services/fact-service';
import { completeTopicGeneration, failTopicGeneration } from '@/lib/database/services/topic-generation-status-service';
import { createTopics, getByFact } from '@/lib/database/services/topic-service';
import logger from '@/lib/logger';
import { CANONICAL_LOCATION_KEY } from '@/lib/mera-harness/core/combined-fact';
import { saveOnboardingCountry } from '@/lib/onboarding-data/answers';
import { upsertLocation } from '@/lib/database/services/location-service';
import { setSetting } from '@/lib/database/services/setting-service';
import { countryFactStatement } from '@/lib/onboarding-data/progress';
import { inHomeQueue, writeHomeTown } from '@/lib/subscription/ensure-country-fact';
import { useForYouStore } from '@/lib/stores/for-you-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/TranslatableDynamic', () => {
    const { Text } = require('react-native');
    return { __esModule: true, default: ({ text }: { text: string }) => <Text>{text}</Text> };
});
jest.mock('@/lib/dialog', () => ({ ...jest.requireActual('@/lib/dialog'), showDialog: jest.fn(async () => true) }));
jest.mock('expo-router', () => {
    const Link = ({ children }: { children: React.ReactElement }) => children;
    Link.AppleZoom = ({ children }: { children: React.ReactElement }) => children;
    return {
        ...jest.requireActual('expo-router/react-navigation'),
        Link,
        router: { push: jest.fn(), back: jest.fn(), canGoBack: () => false },
        useRouter: () => ({ push: jest.fn() }),
        usePathname: () => '/',
        useIsFocused: () => true,
    };
});
import * as factService from '@/lib/database/services/fact-service';
const mockClean = jest.fn(async (): Promise<unknown> => null);
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    cleanFact: () => mockClean(),
    useOnboardingModelReach: () => 'cloud',
}));
const mockRetry = jest.fn();
jest.mock('@/lib/chat-tools/tool-handlers', () => ({
    ...jest.requireActual('@/lib/chat-tools/tool-handlers'),
    triggerTopicGeneration: jest.fn(),
    retryTopicGeneration: (...args: unknown[]) => mockRetry(...args),
}));
const mockMore = jest.fn((): Promise<unknown> => new Promise(() => undefined));
jest.mock('@/lib/database/services/topic-planning-service', () => ({
    ...jest.requireActual('@/lib/database/services/topic-planning-service'),
    generateMoreAndWait: () => mockMore(),
}));
jest.mock('@/lib/database/services/geo-derivation-service', () => ({
    ...jest.requireActual('@/lib/database/services/geo-derivation-service'),
    runGeoDerivationSweep: jest.fn(async () => undefined),
}));

const NL = countryFactStatement('NL')!;
const BEES = 'Zebra keeps bees';

let action: ContinueAction | null = null;
let registry = createBackRegistry();
const onDone = jest.fn();
const open = (country: string | null = 'NL') =>
    render(
        <GestureHandlerRootView>
            <ContinueContext.Provider value={{ set: (a) => void (action = a) }}>
                <OnboardingBackContext.Provider value={registry}>
                    <SetupFacts
                        userId="user-1"
                        counts={{ country, follows: 0, facts: 0, sources: 0 }}
                        news={{ groups: [], anyLoading: false, shownHeadlineTitles: () => [] } as never}
                        onDone={onDone}
                    />
                </OnboardingBackContext.Provider>
            </ContinueContext.Provider>
        </GestureHandlerRootView>,
    );
const relaunch = async (view: Awaited<ReturnType<typeof open>>) => {
    await view.unmount();
    action = null;
    registry = createBackRegistry();
    return open();
};

// As the home writer leaves it: its topic run still to come.
const home = () => addFact(NL, {}, { attribute: CANONICAL_LOCATION_KEY }, { topicsStatus: 'pending' });
const statements = async () => (await getFacts()).map((f) => f.statement).sort();
const idOf = async (statement: string) => (await getFacts()).find((f) => f.statement === statement)!.id;
/** The topic run at its edge: what it leaves behind. */
const topicsLand = async (statement: string, texts = ['dikes', 'cycling']) => {
    const id = await idOf(statement);
    await act(async () => void (await completeTopicGeneration(id, texts)));
};
const topicsView = () => screen.findByTestId('chat-topics-card', undefined, { timeout: 4000 });
const newsView = () => screen.findByTestId('setup-facts-news', undefined, { timeout: 4000 });
const field = () => screen.getByTestId('setup-facts-field-input');
const ask = () => screen.findByTestId('setup-facts-field-input', undefined, { timeout: 4000 });
const next = async () => {
    await waitFor(() => expect(action).toBeTruthy(), { timeout: 10_000 });
    await act(async () => action!.onPress());
};
const back = async () => {
    let caught = false;
    await act(async () => void (caught = registry.closeTop()));
    return caught;
};
const handIn = async (words: string) => {
    await fireEvent.changeText(field(), words);
    await act(async () => void fireEvent(field(), 'submitEditing'));
};
const cards = () => screen.queryAllByTestId(/^fact-card-(?!remove-|chips-|line-|retry-|spinner-)/);
const press = (testID: string) => act(async () => void fireEvent.press(screen.getByTestId(testID)));
/** Home walked through, on the question. */
/** The typed fact is saved and open. */
const saved = () => waitFor(async () => expect((await readSetupFacts()).open?.words).toBeTruthy(), { timeout: 4000 });
const toAsk = async () => {
    await home();
    await topicsLand(NL);
    const view = await open();
    await ask();
    return view;
};
/** The typed fact, saved and on its topics. */
const typed = async (words = 'zebra keeps bees') => {
    sameReading(BEES);
    await handIn(words);
    await saved();
    return screen.findByRole('header', undefined, { timeout: 4000 });
};
const hidden = { includeHiddenElements: true };
const sameReading = (statement: string) => mockClean.mockResolvedValue([{ statement, same: true, skillId: 'topics/hobby' }]);

jest.setTimeout(60_000);
beforeAll(initI18nEn);
beforeEach(async () => {
    for (const f of await getFacts()) await deleteFact(f.id);
    await database.write(async () => {
        for (const table of ['topics', 'locations'])
            for (const row of await database.get(table).query().fetch()) await row.destroyPermanently();
    });
    await clearSetupFacts();
    useForYouStore.setState({ suggestions: [] } as never);
    useNetworkStore.setState({ isConnected: true, serverReachable: true });
    action = null;
    registry = createBackRegistry();
    onDone.mockClear();
    mockRetry.mockReset();
    mockClean.mockReset().mockResolvedValue(null);
});

describe('what opens', () => {
    it('nothing on file: the open field, "I live in <town>" first, and nothing written until the reader says so', async () => {
        await saveOnboardingCountry('NL');
        await writeHomeTown({ countryCode: 'NL', region: 'North Holland', city: 'Amsterdam', normalized: 'amsterdam' });
        await open();
        await ask();
        expect(screen.getByText(/What should Mera know\?/, hidden)).toBeTruthy();
        expect((await screen.findAllByTestId(/^fact-starter-\d/))[0].props.accessibilityLabel).toBe('I live in Amsterdam');
        expect(screen.queryByTestId('onboarding-home-question')).toBeNull();
        expect(await statements()).toEqual([]);
        await next();
        expect(onDone).toHaveBeenCalled();
        await writeHomeTown(null);
    });

    it("a row the released app left, with homeShown in it, still reopens its draft and open fact", async () => {
        await addFact(BEES);
        await setSetting('onboarding_facts', JSON.stringify({ homeShown: false, open: null, draft: 'rows' }));
        const view = await open();
        await ask();
        expect(field().props.value).toBe('rows');
        await view.unmount();
        const id = await idOf(BEES);
        await setSetting('onboarding_facts', JSON.stringify({ homeShown: true, open: { id, stage: 'topics', created: false, words: '', asked: true, home: null } }));
        await topicsLand(BEES);
        await open();
        await topicsView();
    });

    it("facts of the reader's own: their cards and one question, no home walk", async () => {
        await home();
        await addFact(BEES);
        await addFact('Rows on the river');
        await open();
        await ask();
        await waitFor(() => expect(cards()).toHaveLength(3));
        expect(screen.getAllByTestId('setup-facts-field-input')).toHaveLength(1);
        await next();
        expect(onDone).toHaveBeenCalled();
    });

    it('the open fact is gone: the question', async () => {
        const view = await toAsk();
        await typed();
        await view.unmount();
        await act(async () => deleteFact(await idOf(BEES)));
        await open();
        await ask();
        expect((await readSetupFacts()).open).toBeNull();
    });
});

const article = async (statement: string) => {
    const id = await idOf(statement);
    const topic = (await getByFact(id)).find((t) => t.status === 'active' && !t.pendingDeleteAt)!;
    await act(async () =>
        useForYouStore.setState({
            suggestions: [
                {
                    _id: 'a1', articleId: 'a1', status: 'complete', relevance: 0.7, reason: 'r', title_en: 'Dikes hold',
                    title_original: null, language_code: 'en', country_code: 'NL', publication_name: 'NOS', image_url: null,
                    clusters: [], userTopicIds: [topic.id], matchedTopics: [{ topicId: topic.id, text: topic.text }],
                    factIds: [id], firstPubDate: new Date().toISOString(), createdAt: new Date().toISOString(),
                },
            ],
        } as never),
    );
};

it('a fact: finding, topics, news, then the ending, with the topics left counted on its card', async () => {
    await toAsk();
    await typed();
    expect(await screen.findByTestId('onboarding-thinking')).toBeTruthy();
    expect(action).toBeNull();
    await topicsLand(BEES, ['dikes', 'cycling', 'tulips', 'canals']);
    await topicsView();
    for (const topic of (await getByFact(await idOf(BEES))).slice(0, 2)) await press(`chat-topic-chip-remove-${topic.id}`);
    await next();
    await newsView();
    expect(screen.queryByTestId('chat-topics-card')).toBeNull();
    expect(screen.queryByText('A few headlines')).toBeNull();
    await next();
    expect(onDone).toHaveBeenCalled();
});

it('a clear reading saves at once, its topics then its news; Continue is done and never a third question', async () => {
    await toAsk();
    sameReading(BEES);
    await handIn('zebra keeps bees');
    await screen.findByRole('header', undefined, { timeout: 4000 });
    await waitFor(async () => expect(await statements()).toEqual([NL, BEES].sort()));
    expect(screen.queryByTestId('setup-fact-suggestion')).toBeNull();
    // Home's card stands above the reader's own fact.
    await waitFor(async () => expect(screen.getByTestId(`fact-card-${await idOf(NL)}`)).toBeTruthy());
    await topicsLand(BEES);
    await topicsView();
    await next();
    await newsView();
    expect(onDone).not.toHaveBeenCalled();
    await next();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('setup-facts-field-input')).toBeNull();
    expect((await readSetupFacts()).open).toMatchObject({ stage: 'news' });
});

it.each([
    ['setup-fact-suggestion-keep', 'I do bees'],
    ['setup-fact-suggestion-use', BEES],
])('a different reading is asked about; %s saves %s', async (button, saved) => {
    await toAsk();
    mockClean.mockResolvedValue([{ statement: BEES, skillId: 'topics/hobby' }]);
    await fireEvent.changeText(field(), 'i do bees');
    await waitFor(() => expect(mockClean).toHaveBeenCalled(), { timeout: 4000 });
    // Nothing shows before the words are handed in.
    expect(screen.queryByTestId('setup-fact-suggestion')).toBeNull();
    await act(async () => void fireEvent(field(), 'submitEditing'));
    await screen.findByTestId('setup-fact-suggestion', undefined, { timeout: 4000 });
    await press(button);
    await waitFor(async () => expect(await statements()).toEqual([NL, saved].sort()));
});

it('two facts in one sentence: the words are kept, without a box', async () => {
    await toAsk();
    mockClean.mockResolvedValue([{ statement: 'Keeps bees', same: true }, { statement: 'Rows', part: 1 }]);
    await handIn('i keep bees and i row');
    await waitFor(async () => expect(await statements()).toEqual(['I keep bees and i row', NL].sort()), { timeout: 4000 });
    expect(screen.queryByTestId('setup-fact-suggestion')).toBeNull();
});

it('a reading that does not come: the own words after 6 s', async () => {
    await toAsk();
    mockClean.mockReturnValue(new Promise(() => undefined));
    const before = Date.now();
    await fireEvent.changeText(field(), 'i do bees');
    await next();
    expect(screen.getByTestId('setup-facts-waiting')).toBeTruthy();
    await waitFor(async () => expect(await statements()).toEqual([NL, 'I do bees'].sort()), { timeout: 9000 });
    expect(Date.now() - before).toBeGreaterThanOrEqual(5900);
});

it('the question keeps its place while a sentence is sent, and Continue its room', async () => {
    await toAsk();
    const margin = () => StyleSheet.flatten(screen.getByTestId('setup-facts-ask').props.style).marginBottom;
    mockClean.mockReturnValue(new Promise(() => undefined));
    await fireEvent.changeText(field(), 'i do bees');
    const before = margin();
    expect(before).toBeGreaterThanOrEqual(86);
    await next();
    expect(screen.getByTestId('setup-facts-waiting')).toBeTruthy();
    expect(margin()).toBe(before);
});

it('finding for 8 s brings Continue; a failed run says so, tries again, and asks again when back online', async () => {
    await toAsk();
    await typed();
    await screen.findByTestId('onboarding-thinking');
    const before = Date.now();
    await waitFor(() => expect(action).toBeTruthy(), { timeout: 10_000 });
    expect(Date.now() - before).toBeGreaterThanOrEqual(7000);
    const id = await idOf(BEES);
    await act(async () => failTopicGeneration(id, 'down'));
    await screen.findByText("Couldn't find topics.", undefined, { timeout: 4000 });
    expect(action).toMatchObject({ enabled: true });
    await press('setup-facts-retry');
    expect(mockRetry).toHaveBeenCalledTimes(1);
    await act(async () => useNetworkStore.setState({ isConnected: false }));
    expect(screen.getByText("Couldn't find topics.")).toBeTruthy();
    await act(async () => useNetworkStore.setState({ isConnected: true }));
    expect(mockRetry).toHaveBeenCalledTimes(2);
});

it('a "Find more" that never answers gives Continue back after 8 s', async () => {
    await toAsk();
    await typed();
    await topicsLand(BEES);
    await topicsView();
    await press(`chat-topics-more-${await idOf(BEES)}`);
    await waitFor(() => expect(action).toBeNull());
    await waitFor(() => expect(action).toBeTruthy(), { timeout: 10_000 });
});

it("two homes in one sentence are added, never put in place of the reader's own home", async () => {
    const own = 'Lives in Gammaville';
    await addFact(own, {}, { attribute: CANONICAL_LOCATION_KEY }, { topicsStatus: 'pending' });
    await topicsLand(own);
    await open();
    await ask();
    mockClean.mockResolvedValue([
        { statement: 'Lives in Alphaville', same: true, skillId: 'topics/residence' },
        { statement: 'Lives in Betaville', part: 1, skillId: 'topics/residence' },
    ]);
    await handIn('i live in Alphaville and Betaville');
    await saved();
    expect(await statements()).toEqual(['I live in Alphaville and Betaville', own]);
});

it('the home to replace is chosen when the save gets its turn', async () => {
    // A fact of the reader's own: the page opens on the question, with no home yet.
    await addFact(BEES);
    await open();
    await ask();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    // Another writer (a trial's home) is in the queue ahead of the save.
    void inHomeQueue(async () => {
        await held;
        await home();
    });
    mockClean.mockResolvedValue([{ statement: 'Lives in Alphaville', same: true, skillId: 'topics/residence' }]);
    await handIn('i live in Alphaville');
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)));
    await act(async () => release());
    await saved();
    expect(await statements()).toEqual(['Lives in Alphaville', BEES]);
});

it('a screen reader is moved to each new fact and told what the page is doing', async () => {
    const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => undefined);
    await toAsk();
    expect(focus).toHaveBeenCalledTimes(1);
    await typed();
    await screen.findByTestId('onboarding-thinking');
    await waitFor(() => expect(said).toHaveBeenCalledWith('Mera is finding topics'));
    expect(focus).toHaveBeenCalledTimes(2);
    const id = await idOf(BEES);
    await act(async () => failTopicGeneration(id, 'down'));
    await waitFor(() => expect(said).toHaveBeenCalledWith("Couldn't find topics."), { timeout: 4000 });
    await topicsLand(BEES);
    await waitFor(() => expect(said).toHaveBeenCalledWith('Mera will track these for you'), { timeout: 4000 });
    await next();
    await newsView();
    expect(focus).toHaveBeenCalledTimes(3);
    said.mockRestore();
    focus.mockRestore();
});

it('words handed in outlast a relaunch before the save, unsaved; emptying or saving drops them', async () => {
    let view = await toAsk();
    mockClean.mockReturnValue(new Promise(() => undefined));
    await handIn('zebra keeps bees');
    view = await relaunch(view);
    await ask();
    expect(field().props.value).toBe('zebra keeps bees');
    expect(screen.queryByTestId('setup-facts-waiting')).toBeNull();
    expect(await statements()).toEqual([NL]);
    await fireEvent.changeText(field(), '');
    await waitFor(async () => expect((await readSetupFacts()).draft).toBeUndefined());
    sameReading(BEES);
    await handIn('zebra keeps bees');
    await saved();
    expect((await readSetupFacts()).draft).toBeUndefined();
    await screen.findByRole('header');
    // Taken back, they are a draft again.
    expect(await back()).toBe(true);
    await relaunch(view);
    await ask();
    expect(field().props.value).toBe('zebra keeps bees');
});

it('news: the watching line without articles; the articles when there are some', async () => {
    await toAsk();
    await typed();
    await topicsLand(BEES);
    await topicsView();
    await next();
    await newsView();
    expect(action).toMatchObject({ enabled: true });
    await article(BEES);
    expect(await screen.findByText('Dikes hold', undefined, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByTestId('onboarding-news-watching')).toBeNull();
});

it('news of a fact whose topic run failed: the watching line', async () => {
    await toAsk();
    await typed();
    const id = await idOf(BEES);
    await act(async () => failTopicGeneration(id, 'down'));
    await screen.findByTestId('setup-facts-retry', undefined, { timeout: 4000 });
    await next();
    expect(await screen.findByTestId('onboarding-news-watching')).toBeTruthy();
});

it('a relaunch reopens the same fact on its topics or news', async () => {
    let view = await toAsk();
    await typed();
    await topicsLand(BEES);
    view = await relaunch(view);
    await topicsView();
    await next();
    await relaunch(view);
    await newsView();
    expect(await statements()).toEqual([NL, BEES].sort());
});

it('Back: news, topics, the typed fact undone, the words, then not caught', async () => {
    await toAsk();
    sameReading(BEES);
    await handIn('zebra keeps bees');
    await saved();
    await topicsLand(BEES);
    await topicsView();
    await next();
    await newsView();
    expect(await back()).toBe(true);
    await topicsView();
    expect(await back()).toBe(true);
    await ask();
    expect(field().props.value).toBe('zebra keeps bees');
    await waitFor(async () => expect(await statements()).toEqual([NL]));
    expect(await back()).toBe(true);
    expect(field().props.value).toBe('');
    expect(await back()).toBe(false);
});

it("a home that replaced the country's comes back with Back", async () => {
    await toAsk();
    mockClean.mockResolvedValue([{ statement: 'Lives in Alphaville', same: true, skillId: 'topics/residence' }]);
    await handIn('i live in Alphaville');
    await saved();
    expect(await statements()).toEqual(['Lives in Alphaville']);
    expect(await back()).toBe(true);
    await waitFor(async () => expect(await statements()).toEqual([NL]));
    // Back clears the words and then leaves the page.
    await ask();
    expect(await back()).toBe(true);
    expect(await back()).toBe(false);
});

// After a home is replaced the flow counts the new home's country: the page is opened again with it.
it.each([
    ["the country's own sentence", NL],
    ['a home the reader typed', 'Lives in Gammaville'],
])('a replaced home comes back exactly as it was, %s', async (_name, old) => {
    await addFact(old, {}, { attribute: CANONICAL_LOCATION_KEY }, { topicsStatus: 'pending' });
    await addFact(BEES);
    await saveOnboardingCountry('NL');
    const view = await open();
    await ask();
    const moved = countryFactStatement('DE')!;
    mockClean.mockResolvedValue([{ statement: moved, same: true, skillId: 'topics/residence' }]);
    await handIn('i live in Germany');
    // A home the reader wrote is replaced only from the fact card.
    if (old !== NL) {
        const replace = await screen.findByTestId('fact-choice-add-0', undefined, { timeout: 4000 });
        await waitFor(() => expect(replace).toBeEnabled());
        await act(async () => void fireEvent.press(replace));
    }
    await saved();
    expect(await statements()).toEqual([moved, BEES].sort());
    await view.unmount();
    action = null;
    registry = createBackRegistry();
    await open('DE');
    await topicsView().catch(() => screen.findByTestId('onboarding-thinking'));
    expect(await back()).toBe(true);
    await waitFor(async () => expect(await statements()).toEqual([old, BEES].sort()));
});

it('Back, then the same words again: a new fact, not the one that was going', async () => {
    await toAsk();
    sameReading(BEES);
    await handIn('zebra keeps bees');
    await saved();
    expect(await back()).toBe(true);
    await ask();
    await act(async () => void fireEvent(field(), 'submitEditing'));
    await waitFor(async () => expect((await readSetupFacts()).open).toMatchObject({ created: true }), { timeout: 4000 });
    await act(async () => new Promise((r) => setTimeout(r, 300)));
    expect(await statements()).toEqual([NL, BEES].sort());
});

it('the open fact goes while it is open: the question', async () => {
    await toAsk();
    await typed();
    await topicsLand(BEES);
    await topicsView();
    await act(async () => deleteFact(await idOf(BEES)));
    await ask();
});

it('the minus on home is final: "I live in" is offered and a relaunch does not bring it back', async () => {
    await upsertLocation({ countryCode: 'NL', role: 'home' });
    const view = await toAsk();
    const offered = () => screen.queryByText(/I live in the Netherlands/, { includeHiddenElements: true });
    expect(offered()).toBeNull();
    await press(`fact-card-remove-${await idOf(NL)}`);
    await waitFor(() => expect(offered()).toBeTruthy());
    await relaunch(view);
    await ask();
    expect(await statements()).toEqual([]);
});

it('a save that fails says so and keeps the words; no fact text reaches a log or a testID', async () => {
    const target = logger as unknown as Record<string, (...args: unknown[]) => void>;
    const spies = Object.keys(target).filter((k) => typeof target[k] === 'function').map((k) => jest.spyOn(target, k));
    const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
    await toAsk();
    sameReading(BEES);
    const write = jest.spyOn(database, 'write').mockRejectedValue(new Error(BEES));
    await handIn('zebra keeps bees');
    await waitFor(() => expect(error).toHaveBeenCalledWith("Couldn't save this fact. Try again.", ''), { timeout: 4000 });
    write.mockRestore();
    expect(field().props.value).toBe('zebra keeps bees');
    await handIn('zebra keeps bees');
    await waitFor(async () => expect(await statements()).toHaveLength(2), { timeout: 4000 });
    expect(spies.flatMap((s) => s.mock.calls).map(String).join()).not.toMatch(/zebra/i);
    expect(screen.queryAllByTestId(/zebra/i)).toEqual([]);
    spies.forEach((s) => s.mockRestore());
    error.mockRestore();
});
