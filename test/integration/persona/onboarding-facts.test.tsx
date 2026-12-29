// The fact ask page at its seam: the real step, the chat's real fact card and the in-memory database; the
// model calls, the card's commit and the fact writer are faked at their seams (flow/deps, fact-commit). The
// data area tests what a save writes, the model area what Mera answers; this file covers what the page
// decides: the cycling examples, Mera's readings on the chat's fact card, that nothing saves before a tap,
// that a home replaces the one on file, and how a saved fact is edited.
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { toastManager } from '@/lib/toast-manager';

import { createBackRegistry, OnboardingBackContext } from '@/components/custom/onboarding/flow/back';
import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import FactsStep from '@/components/custom/onboarding/steps/FactsStep';
import { addFact } from '@/lib/database/services/fact-service';
import { createTopics, getByFact } from '@/lib/database/services/topic-service';
import { CANONICAL_LOCATION_KEY } from '@/lib/mera-harness/core/combined-fact';
import { initI18nEn } from '@/test/helpers';
import { countryFactStatement } from '@/lib/onboarding-data/progress';
import { resetPickSlots } from '@/lib/onboarding-data/slots';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
// Translation passes text through, tagged, so a test can tell a translated row from one drawn as typed.
jest.mock('@/components/custom/TranslatableDynamic', () => {
    const { Text } = require('react-native');
    return { __esModule: true, default: ({ text }: { text: string }) => <Text testID={`translated:${text}`}>{text}</Text> };
});

type Commit = { statement: string; skillId?: string; questionnaire?: { attribute?: string }; replaces?: string };
const mockCommit = jest.fn(async (choices: Commit[]) => ({
    savedFacts: [{ id: 'fact-1', statement: choices[0].statement }],
    conflicts: [] as unknown[],
}));
jest.mock('@/lib/chat-tools/fact-commit', () => ({
    ...jest.requireActual('@/lib/chat-tools/fact-commit'),
    commitFactChoices: (choices: Commit[]) => mockCommit(choices),
}));
const mockSave = jest.fn(async (_statement: string, _opts?: object) => ({ factId: 'restored' }));
const mockDelete = jest.fn(async (_id: string) => undefined);
const mockClean = jest.fn(async (): Promise<unknown> => null);
const mockState = { reach: 'cloud', topicsStatus: 'done' };
const mockRetry = jest.fn();
const mockGenerate = jest.fn(async (..._args: unknown[]): Promise<unknown> => ({ mode: 'inline', added: 2 }));
jest.mock('@/components/custom/onboarding/flow/deps', () => {
    const actual = jest.requireActual('@/components/custom/onboarding/flow/deps');
    return {
        ...actual,
        saveOnboardingFact: (...args: [string, object?]) => mockSave(...args),
        deleteFact: (id: string) => mockDelete(id),
        cleanFact: () => mockClean(),
        useOnboardingModelReach: () => mockState.reach,
    };
});
// The topics are real rows on the in-memory database; the fact row itself is faked by the commit above, so
// its generation status and the model calls behind Retry and Find more are faked at their seams.
jest.mock('@/lib/database/services/fact-service', () => ({
    ...jest.requireActual('@/lib/database/services/fact-service'),
    observeTopicsStatus: () => require('rxjs').of(mockState.topicsStatus),
}));
jest.mock('@/lib/database/services/topic-planning-service', () => ({
    ...jest.requireActual('@/lib/database/services/topic-planning-service'),
    generateMoreAndWait: (...args: unknown[]) => mockGenerate(...args),
}));
jest.mock('@/lib/chat-tools/tool-handlers', () => ({
    ...jest.requireActual('@/lib/chat-tools/tool-handlers'),
    retryTopicGeneration: (...args: unknown[]) => mockRetry(...args),
}));

const NEWS = { groups: [], anyLoading: false, retry: () => undefined, shownHeadlineTitles: () => [] };
const counts = (facts: number) => ({ country: 'NL', follows: 3, facts, sources: 0 });

let action: ContinueAction | null = null;
const registry = createBackRegistry();
const onDone = jest.fn();
const open = (nth: 1 | 2 = 1, facts = 0) =>
    render(
        <ContinueContext.Provider value={{ set: (a) => void (action = a) }}>
            <OnboardingBackContext.Provider value={registry}>
                <FactsStep userId="user-1" counts={counts(facts)} news={NEWS} nth={nth} onDone={onDone} />
            </OnboardingBackContext.Provider>
        </ContinueContext.Provider>,
    );
const input = () => screen.getByTestId('onboarding-fact-input');
const typeAndClose = async (text: string) => {
    await fireEvent.changeText(input(), text);
    await fireEvent(input(), 'submitEditing');
};
const pressContinue = () => act(async () => action!.onPress());
const toTopics = () => screen.findByTestId('chat-topics-card', undefined, { timeout: 4000 });
const card = () => screen.findByTestId('fact-choice-add-0', undefined, { timeout: 4000 });
/** Tap a reading on the card (0 is preselected), then Add. */
const add = async (option = 0) => {
    await card();
    if (option > 0) await fireEvent.press(screen.getByTestId(`fact-choice-option-0-${option}`));
    await act(async () => fireEvent.press(screen.getByTestId('fact-choice-add-0')));
};

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(async () => {
    await createTopics([{ factId: 'fact-1', text: 'Amsterdam housing', weight: 1 }]);
    resetPickSlots();
    action = null;
    mockSave.mockClear();
    mockCommit.mockClear();
    mockDelete.mockClear();
    mockClean.mockReset().mockResolvedValue(null);
    mockState.reach = 'cloud';
    mockState.topicsStatus = 'done';
    mockRetry.mockClear();
    mockGenerate.mockReset().mockResolvedValue({ mode: 'inline', added: 2 });
    onDone.mockClear();
});

it('the second fact page asks for one more', async () => {
    await open(2, 1);
    expect(screen.getByText(/^What else should Mera know\?/, { includeHiddenElements: true })).toBeTruthy();
});

it('the first fact page keeps its plain title', async () => {
    await open();
    expect(screen.queryByText(/Let's add one more/, { includeHiddenElements: true })).toBeNull();
    expect(screen.getByText(/^What should Mera know\?/, { includeHiddenElements: true })).toBeTruthy();
});

it("shows Mera's mark in the card's place while Mera writes it, then the card", async () => {
    let answer: (v: unknown) => void = () => undefined;
    mockClean.mockImplementation(() => new Promise((r) => (answer = r)));
    await open();
    await typeAndClose('fiets naar werk');
    expect(await screen.findByTestId('onboarding-fact-writing')).toBeTruthy();
    expect(screen.queryByTestId('fact-choice-add-0')).toBeNull();
    // The call goes out after the typing pause; answering before it would resolve nothing.
    await waitFor(() => expect(mockClean).toHaveBeenCalled());
    await act(async () => answer([{ display: 'Ik fiets naar mijn werk', statement: 'I cycle to work', skillId: 'topics/commute' }]));
    await card();
    expect(screen.queryByTestId('onboarding-fact-writing')).toBeNull();
});

describe('the fact\u2019s topics', () => {
    const toFactTopics = async () => {
        mockClean.mockResolvedValue([{ display: 'Ik fiets naar mijn werk', statement: 'I cycle to work', skillId: 'topics/commute' }]);
        await open();
        await typeAndClose('fiets naar werk');
        await add();
        await toTopics();
    };
    // A deleted topic is staged (pending_delete_at) until its undo window closes.
    const activeTopics = async () =>
        (await getByFact('fact-1')).filter((t) => t.status === 'active' && !t.pendingDeleteAt).map((t) => t.text).sort();

    it('a topic can be deleted with Undo, the last one stays, and Find more adds topics', async () => {
        await createTopics([{ factId: 'fact-1', text: 'Amsterdam metro', weight: 1 }]);
        await toFactTopics();
        const [housing, metro] = (await getByFact('fact-1')).sort((x, y) => x.text.localeCompare(y.text));

        const remove = await screen.findByTestId(`chat-topic-chip-remove-${housing.id}`);
        await act(async () => fireEvent.press(remove));
        await waitFor(async () => expect(await activeTopics()).toEqual(['Amsterdam metro']));
        // The one left cannot go: a fact needs a topic to bring news.
        expect(screen.queryByTestId(`chat-topic-chip-remove-${metro.id}`)).toBeNull();
        await act(async () => fireEvent.press(screen.getByTestId(`chat-topic-chip-undo-${housing.id}`)));
        await waitFor(async () => expect(await activeTopics()).toEqual(['Amsterdam housing', 'Amsterdam metro']));
        expect(await screen.findByTestId(`chat-topic-chip-remove-${metro.id}`)).toBeTruthy();

        // Find more asks with the fact's skill; Continue hides while it runs.
        let finish: () => void = () => undefined;
        mockGenerate.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finish = () => {
                        void createTopics([{ factId: 'fact-1', text: 'Amsterdam bike lanes', weight: 1 }]).then(() =>
                            resolve({ mode: 'inline', added: 1 }),
                        );
                    };
                }),
        );
        const pill = screen.getByTestId('chat-topics-more-fact-1');
        expect(pill.props.accessibilityLabel).toBe('Find more topics');
        expect(action).toMatchObject({ enabled: true });
        // Not awaited: the press waits for the run, which waits for finish() below.
        await act(async () => void fireEvent.press(pill));
        expect(mockGenerate).toHaveBeenCalledWith('fact-1', 'I cycle to work', { skillId: 'topics/commute' });
        expect(action).toBeNull();
        await act(async () => finish());
        expect(await screen.findByText('Added 1 topic')).toBeTruthy();
        expect(await screen.findByText('Amsterdam bike lanes')).toBeTruthy();
        expect(action).toMatchObject({ enabled: true });
    });

    it('says when there is nothing new, and when it failed', async () => {
        await toFactTopics();
        mockGenerate.mockResolvedValueOnce({ mode: 'queued', added: 0 }).mockResolvedValueOnce({ mode: 'skipped', added: 0 });
        await act(async () => fireEvent.press(screen.getByTestId('chat-topics-more-fact-1')));
        expect(await screen.findByText('Nothing new to add right now')).toBeTruthy();
        await act(async () => fireEvent.press(screen.getByTestId('chat-topics-more-fact-1')));
        expect(await screen.findByText("Couldn't find topics. Try again.")).toBeTruthy();
    });

    it('an answer for a fact the reader replaced says nothing under the new fact', async () => {
        const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
        await toFactTopics();
        let answer: (added: number) => void = () => undefined;
        mockGenerate.mockImplementationOnce(() => new Promise((resolve) => (answer = (added) => resolve({ mode: 'inline', added }))));
        await act(async () => void fireEvent.press(screen.getByTestId('chat-topics-more-fact-1')));
        // The reader edits the blank (the fact goes) and adds a new version.
        mockCommit.mockResolvedValueOnce({ savedFacts: [{ id: 'fact-2', statement: 'I cycle home' }], conflicts: [] });
        await typeAndClose('fiets naar huis');
        await add();
        await toTopics();
        await act(async () => answer(5));
        expect(screen.queryByText('Added 5 topics')).toBeNull();
        expect(announce).not.toHaveBeenCalled();
        expect(screen.getByTestId('chat-topics-more-fact-2').props.accessibilityState).toMatchObject({ disabled: false });
        expect(action).toMatchObject({ enabled: true });
        announce.mockRestore();
    });

    it('is not offered while the topics failed (the retry shows instead)', async () => {
        mockState.topicsStatus = 'error';
        await toFactTopics();
        expect(await screen.findByTestId('chat-topics-retry')).toBeTruthy();
        expect(screen.queryByTestId('chat-topics-more-fact-1')).toBeNull();
    });

    it('shows none of the chat\u2019s own lines', async () => {
        await toFactTopics();
        expect(screen.queryByTestId('chat-topics-header-fact-1')).toBeNull();
        expect(screen.queryByTestId('chat-topics-saved-fact-1')).toBeNull();
    });
});

describe('the empty blank', () => {
    it('shows the cycling profile examples under it, and Continue is hidden', async () => {
        await open();
        expect(await screen.findByTestId('chat-sample')).toBeTruthy();
        expect(action).toBeNull();
    });
});

describe('the readings', () => {
    it('typing shows Mera’s readings on the chat’s fact card after a short pause, the reader’s words last', async () => {
        mockClean.mockResolvedValue([
            { display: 'Ik fiets naar mijn werk', statement: 'I cycle to work', skillId: 'topics/commute' },
            { display: 'Ik fiets', statement: 'I cycle', skillId: 'topics/interest' },
        ]);
        await open();
        await fireEvent.changeText(input(), 'fiets naar werk');
        expect(screen.queryByTestId('chat-sample')).toBeNull();
        // No Return and no keyboard close: the pause alone asks Mera.
        await card();
        expect(screen.getByTestId('fact-choice-option-0-0').props.accessibilityLabel).toBe('I cycle to work');
        expect(screen.getByTestId('fact-choice-option-0-1').props.accessibilityLabel).toBe('I cycle');
        expect(screen.getByTestId('fact-choice-option-0-2').props.accessibilityLabel).toBe('Fiets naar werk');
        expect(mockCommit).not.toHaveBeenCalled();
    });

    it('a reading that says what the reader typed is the only row', async () => {
        mockClean.mockResolvedValue([{ display: 'Ik woon in Nieuw-West', statement: 'Lives in Nieuw-West, Amsterdam', skillId: 'topics/residence', same: true }]);
        await open();
        await typeAndClose('live in niew west amsterdam');
        await card();
        expect(screen.getByTestId('fact-choice-add-0')).toBeTruthy();
        expect(screen.queryByTestId('fact-choice-option-0-1')).toBeNull();
        await add();
        expect(mockCommit.mock.calls[0][0][0]).toMatchObject({ statement: 'Lives in Nieuw-West, Amsterdam', questionnaire: { attribute: CANONICAL_LOCATION_KEY } });
    });

    it('keeps the reader’s words when their text held a second fact, whatever the first reading claims', async () => {
        mockClean.mockResolvedValue([
            { display: 'Bakery', statement: 'Runs a bakery', skillId: 'topics/profession', same: true },
            { display: 'Weather', statement: 'Wants to follow weather news', skillId: 'topics/interest', part: 1 },
        ]);
        await open();
        await typeAndClose('run a bakery, show weather');
        await card();
        expect(screen.getByTestId('fact-choice-option-0-1').props.accessibilityLabel).toBe('Run a bakery, show weather');
    });

    it('a message Mera split into several facts offers the first fact only on this card', async () => {
        mockClean.mockResolvedValue([
            { display: 'Fietst naar werk', statement: 'Bikes to work', skillId: 'topics/commute' },
            { display: 'Wil weernieuws volgen', statement: 'Wants to follow weather news', skillId: 'topics/interest', part: 1 },
        ]);
        await open();
        await fireEvent.changeText(input(), 'ik fiets naar werk, toon weer');
        await card();
        expect(screen.getByTestId('fact-choice-option-0-0').props.accessibilityLabel).toBe('Bikes to work');
        expect(screen.getByTestId('fact-choice-option-0-1').props.accessibilityLabel).toBe('Ik fiets naar werk, toon weer');
        expect(screen.queryByTestId('fact-choice-option-0-2')).toBeNull();
    });

    it('asks for a missing detail; a tap joins the answer to the words and Mera reads them again, two questions at most', async () => {
        const askFor = (question: string, options: string[]) => [{ display: 'Weer', statement: 'Wants weather news', skillId: 'topics/interest', ask: { question, options } }];
        mockClean.mockResolvedValueOnce(askFor('Welke plek?', ['Amsterdam', 'Utrecht']));
        mockClean.mockResolvedValueOnce(askFor('Welk deel?', ['Noord', 'Zuid']));
        mockClean.mockResolvedValue(askFor('Nog iets?', ['Ja', 'Nee']));
        await open();
        await typeAndClose('toon het weer');
        await fireEvent.press(await screen.findByText('Amsterdam'));
        await waitFor(() => expect(input().props.value).toBe('toon het weer, Amsterdam'));
        await fireEvent.press(await screen.findByText('Zuid'));
        await waitFor(() => expect(input().props.value).toBe('toon het weer, Amsterdam, Zuid'));
        await card();
        expect(screen.queryByText('Nog iets?')).toBeNull();
    });

    it('Skip hides the question and leaves the card to add as typed', async () => {
        mockClean.mockResolvedValue([{ display: 'Weer', statement: 'Wants weather news', skillId: 'topics/interest', ask: { question: 'Welke plek?', options: ['Amsterdam', 'Utrecht'] } }]);
        await open();
        await typeAndClose('toon het weer');
        expect(await screen.findByText('Welke plek?')).toBeTruthy();
        await fireEvent.press(screen.getByTestId('ask-choice-option-2'));
        await waitFor(() => expect(screen.queryByText('Welke plek?')).toBeNull());
        await card();
    });

    it('asks from 3 characters only, and Return asks at once instead of after the pause', async () => {
        await open();
        await fireEvent.changeText(input(), 'ab');
        await act(async () => new Promise((resolve) => setTimeout(resolve, 700)));
        expect(mockClean).not.toHaveBeenCalled();
        await fireEvent.changeText(input(), 'abc');
        await fireEvent(input(), 'submitEditing');
        await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
        expect(mockClean).toHaveBeenCalledTimes(1);
    });

    it('Add saves the chosen reading with its skill; Mera’s mark shows until its topics land, then Continue', async () => {
        mockClean.mockResolvedValue([{ display: 'Ik fiets naar mijn werk', statement: 'I cycle to work', skillId: 'topics/commute' }]);
        await open();
        await typeAndClose('fiets naar werk');
        await add();
        expect(mockCommit).toHaveBeenCalledWith([expect.objectContaining({ statement: 'I cycle to work', skillId: 'topics/commute' })]);
        expect(mockCommit.mock.calls[0][0][0].replaces).toBeUndefined();
        expect(screen.getByTestId('onboarding-thinking')).toBeTruthy();
        expect(action).toBeNull();
        await toTopics();
        expect(screen.getByText('Mera will track these for you')).toBeTruthy();
        // The rows come from the database a moment after the card.
        expect(await screen.findByText('Amsterdam housing', undefined, { timeout: 4000 })).toBeTruthy();
        expect(action).toMatchObject({ enabled: true });

        await pressContinue();
        expect(onDone).toHaveBeenCalled();
        expect(mockCommit).toHaveBeenCalledTimes(1);
    });

    it('Skip saves nothing, keeps the words and puts the card away until they change', async () => {
        await open();
        await typeAndClose('commute to Zuidas');
        await card();
        await act(async () => fireEvent.press(screen.getByTestId('fact-choice-dismiss-0')));
        expect(mockCommit).not.toHaveBeenCalled();
        expect(input().props.value).toBe('commute to Zuidas');
        expect(screen.queryByTestId('fact-choice-add-0')).toBeNull();
        await typeAndClose('commute to Sloterdijk');
        expect(await card()).toBeTruthy();
    });

    it('failed topics offer a quiet retry, and Continue still goes on', async () => {
        mockState.topicsStatus = 'error';
        await open();
        await typeAndClose('have a pet');
        await add();
        await fireEvent.press(await screen.findByTestId('chat-topics-retry', undefined, { timeout: 4000 }));
        expect(mockRetry).toHaveBeenCalledWith('fact-1', 'Have a pet', undefined);
        expect(action).toMatchObject({ enabled: true });
    });

    it('editing after the topics show deletes the fact, hides Continue and brings the card back', async () => {
        await open();
        await typeAndClose('commute to Zuidas');
        await add();
        await toTopics();
        expect(action).toMatchObject({ enabled: true });
        await typeAndClose('commute to Sloterdijk');
        await waitFor(() => expect(mockDelete).toHaveBeenCalledWith('fact-1'));
        expect(action).toBeNull();
        expect(await card()).toBeTruthy();
    });

    it('Back in the topics deletes the fact and returns to the card with the words', async () => {
        await open();
        await typeAndClose('commute to Zuidas');
        await add();
        await toTopics();
        await act(() => void registry.closeTop());
        await waitFor(() => expect(mockDelete).toHaveBeenCalledWith('fact-1'));
        expect(mockSave).not.toHaveBeenCalled(); // nothing was replaced, nothing comes back
        expect(input().props.value).toBe('commute to Zuidas');
        expect(await card()).toBeTruthy();
    });

    it('the as-written reading stores the sentence exactly as typed', async () => {
        mockClean.mockResolvedValue([{ display: 'Ik pendel', statement: 'Commutes to Zuidas', skillId: 'topics/commute' }]);
        await open();
        await typeAndClose('commute to zuidas daily');
        await add(1);
        expect(mockCommit).toHaveBeenCalledWith([expect.objectContaining({ statement: 'Commute to zuidas daily' })]);
    });

    it('the reader’s own words show exactly as typed, never through translation', async () => {
        mockClean.mockResolvedValue([{ display: 'Main Amsterdam holiday par ja raha hoon', statement: 'Is going to Amsterdam on holiday', skillId: 'topics/generic' }]);
        await open();
        await typeAndClose('Main amsterdam jaa rha holiday pr');
        await card();
        // The rows' visuals sit under a labelled button, hidden from screen readers.
        const hidden = { includeHiddenElements: true };
        expect(screen.getByTestId('translated:Is going to Amsterdam on holiday', hidden)).toBeTruthy();
        expect(screen.getByText('Main amsterdam jaa rha holiday pr', hidden)).toBeTruthy();
        expect(screen.queryByTestId('translated:Main amsterdam jaa rha holiday pr', hidden)).toBeNull();
    });

    it('with Mera unreachable the card holds only the words as written, and no call is made', async () => {
        mockState.reach = 'none';
        await open();
        await typeAndClose('commute to Zuidas');
        await card();
        expect(screen.getByTestId('fact-choice-option-0-0').props.accessibilityLabel).toBe('Commute to Zuidas');
        expect(screen.queryByTestId('fact-choice-option-0-1')).toBeNull();
        expect(mockClean).not.toHaveBeenCalled();
    });

    it('a failed save says so and stays on the page', async () => {
        const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
        mockCommit.mockRejectedValueOnce(new Error('offline'));
        await open();
        await typeAndClose('commute to Zuidas');
        await add();
        expect(error).toHaveBeenCalledWith("Couldn't save this fact. Try again.", '');
        expect(screen.queryByTestId('onboarding-thinking')).toBeNull();
        expect(onDone).not.toHaveBeenCalled();
        error.mockRestore();
    });
});

describe('a new home', () => {
    const typeHome = async () => {
        mockClean.mockResolvedValue([{ display: 'मैं मैनहट्टन में रहता हूँ', statement: 'Lives in Manhattan', skillId: 'topics/residence' }]);
        await open();
        await typeAndClose('मैं मैनहट्टन में रहता हूँ');
        await card();
    };

    it('asks to replace the country’s home fact, and saves nothing before the tap', async () => {
        const home = await addFact('Lives in the Netherlands', undefined, { attribute: CANONICAL_LOCATION_KEY });
        await typeHome();
        expect(await screen.findByTestId('fact-choice-replaces-0')).toHaveTextContent(/Lives in the Netherlands/);
        expect(screen.getByTestId('fact-choice-keep-both-0')).toBeTruthy();
        expect(mockCommit).not.toHaveBeenCalled();

        await add();
        expect(mockCommit).toHaveBeenCalledWith([
            expect.objectContaining({
                statement: 'Lives in Manhattan',
                replaces: home.id,
                questionnaire: { attribute: CANONICAL_LOCATION_KEY },
                skillId: 'topics/residence',
            }),
        ]);
        await toTopics();
    });

    it('Back after a replace takes the new home back and puts the old one back', async () => {
        await addFact('Lives in the Netherlands', undefined, { attribute: CANONICAL_LOCATION_KEY });
        await typeHome();
        await screen.findByTestId('fact-choice-replaces-0');
        await add();
        await toTopics();
        await act(() => void registry.closeTop());
        await waitFor(() =>
            expect(mockSave).toHaveBeenCalledWith('Lives in the Netherlands', { attribute: CANONICAL_LOCATION_KEY, skillId: 'topics/residence' }),
        );
        expect(mockDelete).toHaveBeenCalledWith('fact-1');
    });

    // Someone else's home is never the reader's: the model may drop the relative ("Lives in Amsterdam").
    const expectNoReplace = async () => {
        await card();
        expect(screen.queryByTestId('fact-choice-replaces-0')).toBeNull();
        await add();
        const [choice] = mockCommit.mock.calls[0][0];
        expect(choice.replaces).toBeUndefined();
        expect(choice.questionnaire).toBeUndefined();
    };

    it('a relative named before the verb is not the reader’s home, whatever the reading says', async () => {
        await addFact('Lives in Bhopal, Madhya Pradesh, India', undefined, { attribute: CANONICAL_LOCATION_KEY });
        mockClean.mockResolvedValue([{ display: 'My son lives in Amsterdam', statement: 'Lives in Amsterdam', skillId: 'topics/residence' }]);
        await open();
        await typeAndClose('My son lives in Amsterdam');
        await expectNoReplace();
    });

    it('a reading Mera filed as family is not the reader’s home, in any language', async () => {
        await addFact('Lives in Bhopal, Madhya Pradesh, India', undefined, { attribute: CANONICAL_LOCATION_KEY });
        mockClean.mockResolvedValue([{ display: 'मेरा बेटा एम्स्टर्डम में रहता है', statement: 'Lives in Amsterdam', skillId: 'topics/family' }]);
        await open();
        await typeAndClose('मेरा बेटा एम्स्टर्डम में रहता है');
        await expectNoReplace();
    });

    it('a trip Mera filed as generic is not the reader’s home, even when it reads "Lives in"', async () => {
        await addFact('Lives in Wright Town, Jabalpur', undefined, { attribute: CANONICAL_LOCATION_KEY });
        mockClean.mockResolvedValue([{ display: 'I am going to Lisbon on holiday', statement: 'Lives in Lisbon on holiday next week', skillId: 'topics/generic' }]);
        await open();
        await typeAndClose('am going to Lisbon on holiday next week');
        await expectNoReplace();
    });

    it('the reader’s own words beside a home reading save the home too, in their own words', async () => {
        const home = await addFact('Lives in Wright Town, Jabalpur', undefined, { attribute: CANONICAL_LOCATION_KEY });
        mockClean.mockResolvedValue([{ display: 'I moved to Amsterdam', statement: 'Lives in Amsterdam', skillId: 'topics/residence' }]);
        await open();
        await typeAndClose('moved to amsterdam last year');
        expect(await screen.findByTestId('fact-choice-replaces-0')).toBeTruthy();
        await fireEvent.press(screen.getByTestId('fact-choice-option-0-1'));
        await act(async () => fireEvent.press(screen.getByTestId('fact-choice-add-0')));
        const [choice] = mockCommit.mock.calls[0][0];
        expect(choice).toMatchObject({
            statement: 'Moved to amsterdam last year',
            replaces: home.id,
            questionnaire: { attribute: CANONICAL_LOCATION_KEY },
            skillId: 'topics/residence',
        });
    });

    it('a second reading that is no home saves a plain add with its own skill, beside a home reading', async () => {
        await addFact('Lives in Wright Town, Jabalpur', undefined, { attribute: CANONICAL_LOCATION_KEY });
        mockClean.mockResolvedValue([
            { display: 'मैं एम्स्टर्डम में रहता हूँ', statement: 'Lives in Amsterdam', skillId: 'topics/residence' },
            { display: 'मैं छुट्टी पर एम्स्टर्डम जा रहा हूँ', statement: 'Is going to Amsterdam on holiday', skillId: 'topics/generic' },
        ]);
        await open();
        await typeAndClose('Main amsterdam jaa rha holiday pr');
        expect(await screen.findByTestId('fact-choice-replaces-0')).toBeTruthy();
        await fireEvent.press(screen.getByTestId('fact-choice-option-0-1'));
        expect(screen.queryByTestId('fact-choice-replaces-0')).toBeNull();
        await act(async () => fireEvent.press(screen.getByTestId('fact-choice-add-0')));
        const [choice] = mockCommit.mock.calls[0][0];
        expect(choice).toMatchObject({ statement: 'Is going to Amsterdam on holiday', skillId: 'topics/generic' });
        expect(choice.replaces).toBeUndefined();
        expect(choice.questionnaire).toBeUndefined();
    });

    it('with no home on file it is a plain add with the home key', async () => {
        await typeHome();
        await add();
        const [choice] = mockCommit.mock.calls[0][0];
        expect(choice).toMatchObject({ statement: 'Lives in Manhattan', questionnaire: { attribute: CANONICAL_LOCATION_KEY } });
        expect(choice.replaces).toBeUndefined();
    });
});

describe('a later visit', () => {
    it('shows the saved fact through translation with Continue on, and Continue saves nothing', async () => {
        await addFact('I cycle to work');
        await open(1, 1);
        expect(await screen.findByTestId('onboarding-fact-answered')).toHaveTextContent('I cycle to work');
        expect(screen.queryByTestId('onboarding-fact-input')).toBeNull();
        await waitFor(() => expect(action).toMatchObject({ enabled: true }));
        await pressContinue();
        expect(mockCommit).not.toHaveBeenCalled();
        expect(onDone).toHaveBeenCalled();
    });

    it("is the reader's own fact, never the country step's", async () => {
        await addFact(countryFactStatement('NL')!, {}, { attribute: CANONICAL_LOCATION_KEY });
        await addFact('I cycle to work');
        await open(1, 1);
        expect(await screen.findByTestId('onboarding-fact-answered')).toHaveTextContent('I cycle to work');
    });

    it('a tap edits it; the old fact goes only when the new one is saved with Continue', async () => {
        const old = await addFact('I cycle to work');
        await open(1, 1);
        await fireEvent.press(await screen.findByTestId('onboarding-fact-answered'));
        expect(input().props.value).toBe('I cycle to work');
        expect(action).toBeNull();

        await typeAndClose('commute to Zuidas');
        await add();
        expect(mockDelete).not.toHaveBeenCalled();
        await toTopics();
        await pressContinue();
        expect(mockCommit).toHaveBeenCalledWith([expect.objectContaining({ statement: 'Commute to Zuidas' })]);
        await waitFor(() => expect(mockDelete).toHaveBeenCalledWith(old.id));
    });
});
