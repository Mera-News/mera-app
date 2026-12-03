// The fact ask page at its seam: the real step and the in-memory database; the model calls and the fact
// writer are faked at the screen's seam (flow/deps). The data area tests what a save writes, the model area
// what Mera answers; this file covers what the page decides: the cycling examples, the matches under the
// blank, that a tap only fills the blank, that Continue saves, and how a saved fact is edited.
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { toastManager } from '@/lib/toast-manager';

import { createBackRegistry, OnboardingBackContext } from '@/components/custom/onboarding/flow/back';
import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import FactsStep from '@/components/custom/onboarding/steps/FactsStep';
import { addFact } from '@/lib/database/services/fact-service';
import { initI18nEn } from '@/test/helpers';
import { resetPickSlots } from '@/lib/onboarding-data/slots';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));

const mockSave = jest.fn(async (_statement: string, _opts?: object) => ({ factId: 'fact-1' }));
const mockDelete = jest.fn(async (_id: string) => undefined);
const mockClean = jest.fn(async (): Promise<unknown> => null);
const mockState = { reach: 'cloud', topicsStatus: 'ready' };
const mockRetry = jest.fn();
const mockFindMore = jest.fn(async (_skillId?: string): Promise<number | null> => 2);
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
            retry: mockRetry,
            findMore: (skillId?: string) => mockFindMore(skillId),
        }),
    };
});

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
const toTopics = () => screen.findByTestId('onboarding-topics', undefined, { timeout: 4000 });

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(() => {
    resetPickSlots();
    action = null;
    mockSave.mockClear();
    mockDelete.mockClear();
    mockClean.mockReset().mockResolvedValue(null);
    mockState.reach = 'cloud';
    mockState.topicsStatus = 'ready';
    mockRetry.mockClear();
    mockFindMore.mockReset().mockResolvedValue(2);
    onDone.mockClear();
});

describe('find more topics', () => {
    const toFactTopics = async () => {
        mockClean.mockResolvedValue([{ display: 'Ik fiets naar mijn werk', statement: 'I cycle to work', skillId: 'topics/commute' }]);
        await open();
        await typeAndClose('fiets naar werk');
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-0'));
        await toTopics();
    };

    it('the chat’s pill sits under the topics, asks with the fact’s skill and says what it added', async () => {
        await toFactTopics();
        const pill = screen.getByTestId('onboarding-topics-more');
        expect(pill.props.accessibilityLabel).toBe('Find more topics');
        await act(async () => fireEvent.press(pill));
        expect(mockFindMore).toHaveBeenCalledWith('topics/commute');
        expect(await screen.findByText('Added 2 topics')).toBeTruthy();
    });

    it('says when there is nothing new, and when it failed', async () => {
        await toFactTopics();
        mockFindMore.mockResolvedValueOnce(0).mockResolvedValueOnce(null);
        await act(async () => fireEvent.press(screen.getByTestId('onboarding-topics-more')));
        expect(await screen.findByText('Nothing new to add right now')).toBeTruthy();
        await act(async () => fireEvent.press(screen.getByTestId('onboarding-topics-more')));
        expect(await screen.findByText("Couldn't find topics. Try again.")).toBeTruthy();
    });

    it('an answer for a fact the reader replaced says nothing under the new fact', async () => {
        const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
        await toFactTopics();
        let answer: (added: number) => void = () => undefined;
        mockFindMore.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
        await act(async () => fireEvent.press(screen.getByTestId('onboarding-topics-more')));
        // The reader edits the blank (the fact goes) and picks a new version.
        mockSave.mockResolvedValueOnce({ factId: 'fact-2' });
        await typeAndClose('fiets naar huis');
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-0'));
        await toTopics();
        await act(async () => answer(5));
        expect(screen.queryByText('Added 5 topics')).toBeNull();
        expect(announce).not.toHaveBeenCalled();
        expect(screen.getByTestId('onboarding-topics-more').props.accessibilityLabel).toBe('Find more topics');
        announce.mockRestore();
    });

    it('is not offered while the topics failed (the quiet retry shows instead)', async () => {
        mockState.topicsStatus = 'error';
        await toFactTopics().catch(() => undefined);
        await screen.findByTestId('onboarding-topics-retry', undefined, { timeout: 4000 });
        expect(screen.queryByTestId('onboarding-topics-more')).toBeNull();
    });
});

describe('the empty blank', () => {
    it('shows the cycling profile examples under it, and Continue is off', async () => {
        await open();
        expect(await screen.findByTestId('chat-sample')).toBeTruthy();
        expect(action).toMatchObject({ enabled: false });
    });
});

describe('the matches', () => {
    it('typing shows Mera’s matches after a short pause, like follow, the reader’s words last', async () => {
        mockClean.mockResolvedValue([
            { display: 'Ik fiets naar mijn werk', statement: 'I cycle to work', skillId: 'topics/commute' },
            { display: 'Ik fiets', statement: 'I cycle', skillId: 'topics/interest' },
        ]);
        await open();
        await fireEvent.changeText(input(), 'fiets naar werk');
        expect(screen.queryByTestId('chat-sample')).toBeNull();
        // No Return and no keyboard close: the pause alone asks Mera.
        await screen.findByTestId('onboarding-fact-pick-0', undefined, { timeout: 4000 });
        expect(screen.getByText('Ik fiets naar mijn werk')).toBeTruthy();
        expect(screen.getByText('fiets naar werk (as I wrote it)')).toBeTruthy();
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

    it('a tap fills the blank and saves the fact; Mera’s mark shows until its topics land, then Continue', async () => {
        mockClean.mockResolvedValue([{ display: 'Ik fiets naar mijn werk', statement: 'I cycle to work', skillId: 'topics/commute' }]);
        await open();
        await typeAndClose('fiets naar werk');
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-0'));
        expect(input().props.value).toBe('Ik fiets naar mijn werk');
        // Topics exist only for a saved fact: the tap saves it.
        await waitFor(() => expect(mockSave).toHaveBeenCalledWith('I cycle to work', { skillId: 'topics/commute' }));
        expect(screen.getByTestId('onboarding-thinking')).toBeTruthy();
        expect(action).toMatchObject({ enabled: false });
        await toTopics();
        expect(screen.getByText('Mera will track these for you')).toBeTruthy();
        expect(screen.getByText('Amsterdam housing')).toBeTruthy();
        expect(action).toMatchObject({ enabled: true });

        await pressContinue();
        expect(onDone).toHaveBeenCalled();
        expect(mockSave).toHaveBeenCalledTimes(1);
    });

    it('failed topics offer a quiet retry, and Continue still goes on', async () => {
        mockState.topicsStatus = 'error';
        await open();
        await typeAndClose('have a pet');
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-own'));
        await fireEvent.press(await screen.findByTestId('onboarding-topics-retry', undefined, { timeout: 4000 }));
        expect(mockRetry).toHaveBeenCalled();
        expect(action).toMatchObject({ enabled: true });
    });
    it('editing after the topics show deletes the fact, turns Continue off and brings the matches back', async () => {
        await open();
        await typeAndClose('commute to Zuidas');
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-own'));
        await toTopics();
        expect(action).toMatchObject({ enabled: true });
        await typeAndClose('commute to Sloterdijk');
        expect(mockDelete).toHaveBeenCalledWith('fact-1');
        expect(action).toMatchObject({ enabled: false });
        expect(await screen.findByTestId('onboarding-fact-pick-own')).toBeTruthy();
    });

    it('Back in the topics deletes the fact and returns to the pick with the words', async () => {
        await open();
        await typeAndClose('commute to Zuidas');
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-own'));
        await toTopics();
        await act(() => void registry.closeTop());
        expect(mockDelete).toHaveBeenCalledWith('fact-1');
        expect(input().props.value).toBe('commute to Zuidas');
        expect(await screen.findByTestId('onboarding-fact-pick-own')).toBeTruthy();
    });
    it('the as-written row stores the sentence exactly as shown', async () => {
        await open();
        await typeAndClose('commute to Zuidas');
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-own'));
        await waitFor(() => expect(mockSave).toHaveBeenCalledWith('Commute to Zuidas', {}));
    });

    it('with Mera unreachable only the as-written row shows, and no call is made', async () => {
        mockState.reach = 'none';
        await open();
        await typeAndClose('commute to Zuidas');
        await screen.findByTestId('onboarding-fact-pick-own');
        expect(screen.queryByTestId('onboarding-fact-pick-0')).toBeNull();
        expect(mockClean).not.toHaveBeenCalled();
    });

    it('a failed save says so and stays on the page', async () => {
        const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
        mockSave.mockRejectedValueOnce(new Error('offline'));
        await open();
        await typeAndClose('commute to Zuidas');
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-own'));
        await pressContinue();
        expect(error).toHaveBeenCalledWith("Couldn't save this fact. Try again.", '');
        expect(onDone).not.toHaveBeenCalled();
        error.mockRestore();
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
        expect(mockSave).not.toHaveBeenCalled();
        expect(onDone).toHaveBeenCalled();
    });

    it('a tap edits it; the old fact goes only when the new one is saved with Continue', async () => {
        const old = await addFact('I cycle to work');
        await open(1, 1);
        await fireEvent.press(await screen.findByTestId('onboarding-fact-answered'));
        expect(input().props.value).toBe('I cycle to work');
        expect(action).toMatchObject({ enabled: false });

        await typeAndClose('commute to Zuidas');
        await fireEvent.press(await screen.findByTestId('onboarding-fact-pick-own'));
        expect(mockDelete).not.toHaveBeenCalled();
        await pressContinue();
        expect(mockSave).toHaveBeenCalledWith('Commute to Zuidas', {});
        await waitFor(() => expect(mockDelete).toHaveBeenCalledWith(old.id));
    });
});
