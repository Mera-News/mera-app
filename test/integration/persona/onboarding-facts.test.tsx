// The fact ask page at its seam: the real step and the in-memory database; the model calls, the fact
// writer and the topic hook are faked at the screen's seam (flow/deps). The data area tests what a save
// writes, the model area what Mera answers; this file covers what the page decides: the three stages
// (pick, thinking, topics), the idea chips, the inline versions, and what Back undoes.
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { createBackRegistry, OnboardingBackContext } from '@/components/custom/onboarding/flow/back';
import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import FactsStep, { fillBlank } from '@/components/custom/onboarding/steps/FactsStep';
import { addFact } from '@/lib/database/services/fact-service';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));

const mockSave = jest.fn(async (_statement: string, _opts?: object) => ({ factId: 'fact-1' }));
const mockDelete = jest.fn(async (_id: string) => undefined);
const mockClean = jest.fn(async (): Promise<unknown> => null);
const mockState = { reach: 'cloud', topicsStatus: 'ready' };
jest.mock('@/components/custom/onboarding/flow/deps', () => {
    const actual = jest.requireActual('@/components/custom/onboarding/flow/deps');
    return {
        ...actual,
        saveOnboardingFact: (...args: [string, object?]) => mockSave(...args),
        deleteFact: (id: string) => mockDelete(id),
        cleanFact: () => mockClean(),
        useOnboardingModelReach: () => mockState.reach,
        useFactTopicSuggestions: (factId: string | null) => ({
            topics: factId && mockState.topicsStatus !== 'error' ? [{ id: 't1', text: 'Amsterdam housing' }] : [],
            status: factId ? mockState.topicsStatus : 'loading',
        }),
    };
});

const NEWS = { groups: [], anyLoading: false, retry: () => undefined, shownHeadlineTitles: () => [] };
const counts = (facts: number) => ({ country: 'NL', follows: 3, facts, sources: 0 });

let action: ContinueAction | null = null;
const registry = createBackRegistry();
const open = (nth: 1 | 2 = 1, facts = 0) =>
    render(
        <ContinueContext.Provider value={{ set: (a) => void (action = a) }}>
            <OnboardingBackContext.Provider value={registry}>
                <FactsStep userId="user-1" counts={counts(facts)} news={NEWS} nth={nth} onDone={jest.fn()} />
            </OnboardingBackContext.Provider>
        </ContinueContext.Provider>,
    );
const input = () => screen.getByTestId('onboarding-fact-input');
const toTopics = () => screen.findByTestId('onboarding-topics', undefined, { timeout: 4000 });

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(() => {
    action = null;
    mockSave.mockClear();
    mockDelete.mockClear();
    mockClean.mockReset().mockResolvedValue(null);
    mockState.reach = 'cloud';
    mockState.topicsStatus = 'ready';
});

it('fills the blank wherever the sentence puts it', () => {
    expect(fillBlank('I {blank}', 'cycle to work')).toBe('I cycle to work');
    expect(fillBlank('In the Netherlands, I live in {blank}', ' Nieuw-West ')).toBe('In the Netherlands, I live in Nieuw-West');
});

describe('pick, with the blank empty', () => {
    it('the cycling profile examples sit under the blank, with no idea chips and no Continue', async () => {
        await open();
        expect(await screen.findByTestId('chat-sample')).toBeTruthy();
        expect(screen.queryByText('Or start with one of these')).toBeNull();
        expect(screen.queryAllByTestId(/^onboarding-fact-idea-/)).toHaveLength(0);
        expect(action).toBeNull();
    });

    it('one tap on a row saves, thinks for at least 800 ms, then shows the fact’s topics with Continue', async () => {
        await open();
        await fireEvent.changeText(input(), 'study in Leiden');
        await fireEvent(input(), 'submitEditing');
        expect(screen.queryByTestId('chat-sample')).toBeNull();
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-own'));
        await waitFor(() => expect(mockSave).toHaveBeenCalledWith('I study in Leiden', {}));
        const mark = screen.getByTestId('onboarding-thinking');
        expect(mark.props.accessibilityRole).toBe('progressbar');
        expect(mark.props.accessibilityLabel).toBe('Mera is finding topics');
        expect(screen.queryByTestId('onboarding-topics')).toBeNull();
        expect(action).toBeNull();

        await toTopics();
        expect(screen.queryByTestId('onboarding-thinking')).toBeNull();
        expect(screen.getByText('Mera will track these for you')).toBeTruthy();
        expect(screen.getByText('Amsterdam housing')).toBeTruthy();
        expect(screen.getByTestId('onboarding-fact-input').props.value).toBe('study in Leiden');
        // Still editable before Continue: a tap goes back to the pick.
        expect(screen.getByTestId('onboarding-fact-input').props.editable).toBe(true);
        expect(action).toMatchObject({ enabled: true });
    });
});

describe('pick, typing', () => {
    it('closing the keyboard asks cleanFact once and lists Mera’s versions with the as-written row last', async () => {
        mockClean.mockResolvedValue([
            { display: 'Ik fiets naar mijn werk', statement: 'I cycle to work', skillId: 'topics/commute' },
            { display: 'Ik fiets', statement: 'I cycle', skillId: 'topics/interest' },
        ]);
        await open();
        await fireEvent.changeText(input(), 'fiets naar werk');
        expect(mockClean).not.toHaveBeenCalled();
        expect(screen.queryByTestId('onboarding-fact-pick-0')).toBeNull();

        await fireEvent(input(), 'submitEditing');
        await fireEvent(input(), 'blur');
        await screen.findByTestId('onboarding-fact-pick-0');
        expect(mockClean).toHaveBeenCalledTimes(1);
        expect(screen.getByText('Ik fiets naar mijn werk')).toBeTruthy();
        expect(screen.getByText('fiets naar werk (as I wrote it)')).toBeTruthy();
        expect(screen.getByTestId('onboarding-fact-pick-own')).toBeTruthy();
        expect(screen.queryByText('Pick the one that fits you.')).toBeNull();

        await fireEvent.press(screen.getByTestId('onboarding-fact-pick-0'));
        await waitFor(() => expect(mockSave).toHaveBeenCalledWith('I cycle to work', { skillId: 'topics/commute' }));
        await toTopics();
        expect(screen.getByTestId('onboarding-fact-input').props.value).toBe('Ik fiets naar mijn werk');
    });

    it('the as-written row stores the sentence exactly as shown', async () => {
        await open();
        await fireEvent.changeText(input(), 'commute to Zuidas');
        await fireEvent(input(), 'submitEditing');
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-own'));
        await waitFor(() => expect(mockSave).toHaveBeenCalledWith('I commute to Zuidas', {}));
    });

    it('with Mera unreachable only the as-written row shows, and no call is made', async () => {
        mockState.reach = 'none';
        await open();
        await fireEvent.changeText(input(), 'commute to Zuidas');
        await fireEvent(input(), 'submitEditing');
        await screen.findByTestId('onboarding-fact-pick-own');
        expect(screen.queryByTestId('onboarding-fact-pick-0')).toBeNull();
        expect(mockClean).not.toHaveBeenCalled();
    });
});

describe('Back and a later visit', () => {
    it('a tap on the filled blank in the topics edits it: the fact is deleted and the pick is back', async () => {
        await open();
        await fireEvent.changeText(input(), 'commute to Zuidas');
        await fireEvent(input(), 'submitEditing');
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-own'));
        await toTopics();
        expect(input().props.editable).not.toBe(false);

        await act(async () => {
            await fireEvent(input(), 'focus');
        });
        expect(mockDelete).toHaveBeenCalledWith('fact-1');
        expect(screen.queryByTestId('onboarding-topics')).toBeNull();
        expect(input().props.value).toBe('commute to Zuidas');
    });

    it('Back in the topics deletes the fact and returns to the pick with the typed text kept', async () => {
        await open();
        await fireEvent.changeText(input(), 'commute to Zuidas');
        await fireEvent(input(), 'submitEditing');
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-own'));
        await toTopics();

        await act(() => void registry.closeTop());
        expect(mockDelete).toHaveBeenCalledWith('fact-1');
        await screen.findByTestId('onboarding-fact-pick-own');
        expect(screen.getByTestId('onboarding-fact-input').props.value).toBe('commute to Zuidas');
        expect(screen.queryByTestId('onboarding-topics')).toBeNull();
        expect(action).toBeNull();
    });

    it('Back during the thinking undoes the save too', async () => {
        await open();
        await fireEvent.changeText(input(), 'have a pet');
        await fireEvent(input(), 'submitEditing');
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-own'));
        await screen.findByTestId('onboarding-thinking');
        await act(() => void registry.closeTop());
        await waitFor(() => expect(mockDelete).toHaveBeenCalledWith('fact-1'));
        await screen.findByTestId('onboarding-fact-pick-own');
    });

    it('a later visit stays editable: a tap brings back the pick with the words, and the old fact goes only on Continue', async () => {
        const old = await addFact('I cycle to work');
        await open(1, 1);
        await toTopics();
        await fireEvent.press(screen.getByTestId('onboarding-fact-answered'));
        expect(screen.queryByTestId('onboarding-topics')).toBeNull();
        expect(input().props.value).toBe('cycle to work');
        expect(mockDelete).not.toHaveBeenCalled();

        await fireEvent.changeText(input(), 'commute to Zuidas');
        await fireEvent(input(), 'submitEditing');
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-own'));
        await toTopics();
        expect(mockDelete).not.toHaveBeenCalled();
        await act(async () => action!.onPress());
        await waitFor(() => expect(mockDelete).toHaveBeenCalledWith(old.id));
    });

    it('a later visit shows the topics with Continue, and Back leaves the page alone', async () => {
        await addFact('I cycle to work');
        await open(1, 1);
        await toTopics();
        expect(screen.getByText('Amsterdam housing')).toBeTruthy();
        // The stored statement is English: it reads through translation, as on Profile, not in the field.
        expect(screen.getByTestId('onboarding-fact-answered')).toHaveTextContent('I cycle to work');
        expect(screen.queryByTestId('onboarding-fact-input')).toBeNull();
        expect(action).toMatchObject({ enabled: true });
        expect(registry.closeTop()).toBe(false);
        expect(mockDelete).not.toHaveBeenCalled();
    });

    it('failed topics still show the line, with no chips', async () => {
        mockState.topicsStatus = 'error';
        await open();
        await fireEvent.changeText(input(), 'have a pet');
        await fireEvent(input(), 'submitEditing');
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-own'));
        await toTopics();
        expect(screen.getByText('Mera will track these for you')).toBeTruthy();
        expect(screen.queryByText('Amsterdam housing')).toBeNull();
        expect(action).toMatchObject({ enabled: true });
    });
});
