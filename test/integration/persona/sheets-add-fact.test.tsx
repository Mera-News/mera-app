// The Add a fact sheet at its seam: the real host, store, tall sheet and fact step, the chat's real fact card
// and the in-memory database; the model call, the card's commit and the fact writers are faked at their seams
// (flow/deps, fact-commit), as onboarding-facts.test does. Covers what the sheet decides: the onboarding input
// with its hint and examples, nothing saved before Add and no onboarding slot written, the saved fact read-only
// with its outline-free topics card, Add another and Done, and a close before Add saving nothing.
import React from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import AppSheetHost from '@/components/custom/sheets/AppSheetHost';
import { openAddFactSheet, useAppSheet } from '@/components/custom/sheets/sheet-store';
import { resetPendingPage, usePendingPageStore } from '@/components/custom/nav/navigate-to-page';
import { createTopics } from '@/lib/database/services/topic-service';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/TranslatableDynamic', () => {
    const { Text } = require('react-native');
    return { __esModule: true, default: ({ text }: { text: string }) => <Text>{text}</Text> };
});
// RN's Modal pulls an untransformed native spec; this one reports the dismissal as iOS does.
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const R = jest.requireActual('react');
    const { View } = jest.requireActual('react-native');
    const MockModal = ({ visible, children, onDismiss }: { visible: boolean; children: React.ReactNode; onDismiss?: () => void }) => {
        const was = R.useRef(visible);
        R.useEffect(() => {
            if (was.current && !visible) onDismiss?.();
            was.current = visible;
        }, [visible, onDismiss]);
        return visible ? <View>{children}</View> : null;
    };
    return { __esModule: true, default: MockModal };
});
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireActual('react-native-reanimated/mock');
    return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => false };
});

type Commit = { statement: string };
let mockCommits = 0;
const mockCommit = jest.fn(async (choices: Commit[]) => ({
    savedFacts: [{ id: `fact-${++mockCommits}`, statement: choices[0].statement }],
    conflicts: [] as unknown[],
}));
jest.mock('@/lib/chat-tools/fact-commit', () => ({
    ...jest.requireActual('@/lib/chat-tools/fact-commit'),
    commitFactChoices: (choices: Commit[]) => mockCommit(choices),
}));
const mockClean = jest.fn(async (): Promise<unknown> => null);
const mockDelete = jest.fn(async (_id: string) => undefined);
const mockWriteSlot = jest.fn(async () => undefined);
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    cleanFact: () => mockClean(),
    deleteFact: (id: string) => mockDelete(id),
    writeSlot: () => mockWriteSlot(),
    useOnboardingModelReach: () => 'cloud',
    useOnboardingCounts: () => ({ country: 'NL', follows: 2, facts: 4, sources: 1 }),
}));
jest.mock('@/lib/database/services/fact-service', () => ({
    ...jest.requireActual('@/lib/database/services/fact-service'),
    observeTopicsStatus: () => require('rxjs').of('done'),
}));

const tree = () => (
    <GestureHandlerRootView>
        <AppSheetHost />
    </GestureHandlerRootView>
);
const input = () => screen.getByTestId('onboarding-fact-input');
const typeAndSubmit = async (text: string) => {
    await fireEvent.changeText(input(), text);
    await fireEvent(input(), 'submitEditing');
};
const add = async () => {
    await screen.findByTestId('fact-choice-add-0', undefined, { timeout: 4000 });
    await act(async () => fireEvent.press(screen.getByTestId('fact-choice-add-0')));
    // Mera's mark holds at least 800 ms before the topics show.
    await act(() => new Promise((r) => setTimeout(r, 900)));
};
/** Once the fact's topics are in, the footer shows (Mera's mark holds at least 800 ms first). */
const footer = (id: 'sheet-fact-add-another' | 'sheet-fact-done') => screen.findByTestId(id, undefined, { timeout: 8000 });

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(async () => {
    useAppSheet.setState({ sheet: null, closing: false });
    await createTopics([
        { factId: 'fact-1', text: 'School holidays', weight: 1 },
        { factId: 'fact-2', text: 'Cycling news', weight: 1 },
    ]);
    resetPendingPage();
    mockCommit.mockClear();
    mockCommits = 0;
    mockDelete.mockClear();
    mockWriteSlot.mockClear();
    mockClean.mockReset().mockResolvedValue([{ statement: 'Teaches at a primary school', skillId: 'topics/profession' }]);
});

it('opens with onboarding’s "About me:" blank and the cycling example profile', async () => {
    await render(tree());
    await act(async () => openAddFactSheet());
    expect(await screen.findByText('About me:', { includeHiddenElements: true })).toBeTruthy();
    // No big hint in the blank; its words are still the field's spoken name.
    expect(input().props.placeholder).toBeUndefined();
    expect(input().props.accessibilityLabel).toContain('A fact about you');
    expect(screen.getByTestId('chat-sample')).toBeTruthy();
    // Under the examples, one element for VoiceOver, title then subtext, and nothing to tap.
    const badge = screen.getByTestId('protocol-badge');
    expect(badge.props.accessible).toBe(true);
    expect(badge.props.accessibilityLabel).toBe('Secured with Mera Protocol, Your profile stays on your phone');
    expect(badge.props.onPress).toBeUndefined();
    // Largest text: the sentence, the blank and the badge stop growing at one cap.
    for (const node of [screen.getByText('About me:', { includeHiddenElements: true }), input(), screen.getByText('Secured with Mera Protocol', { includeHiddenElements: true })]) {
        expect(node.props.maxFontSizeMultiplier).toBe(1.4);
    }
    // It goes when the examples go.
    await fireEvent.changeText(input(), 'i teach');
    expect(screen.queryByTestId('protocol-badge')).toBeNull();
    // A later visit's stored answer never shows: the sheet always asks for a new fact.
    expect(screen.queryByTestId('onboarding-fact-answered')).toBeNull();
});

it('Add saves once with no onboarding slot, then shows the fact read-only, its outline-free topics and the footer', async () => {
    await render(tree());
    await act(async () => openAddFactSheet());
    await typeAndSubmit('i teach at a school');
    expect(mockCommit).not.toHaveBeenCalled();
    await add();

    expect(mockCommit).toHaveBeenCalledTimes(1);
    expect(mockCommit.mock.calls[0][0][0].statement).toBe('Teaches at a primary school');
    const card = await screen.findByTestId('chat-topics-card', undefined, { timeout: 4000 });
    expect(StyleSheet.flatten(card.props.style).borderWidth).toBe(0);
    expect(screen.getByTestId('sheet-fact-saved')).toBeTruthy();
    expect(screen.queryByTestId('onboarding-fact-input')).toBeNull();
    expect(screen.getByText('Mera will track these for you')).toBeTruthy();
    expect(await footer('sheet-fact-add-another')).toBeTruthy();
    expect(screen.getByTestId('sheet-fact-done')).toBeTruthy();
    expect(mockWriteSlot).not.toHaveBeenCalled();
});

it('Add another gives a fresh blank and keeps the first fact; Done closes and clears the store', async () => {
    await render(tree());
    await act(async () => openAddFactSheet());
    await typeAndSubmit('i teach at a school');
    await add();
    await act(async () => fireEvent.press(await footer('sheet-fact-add-another')));

    expect(input().props.value).toBe('');
    expect(screen.queryByTestId('sheet-fact-add-another')).toBeNull();
    mockClean.mockResolvedValue([{ statement: 'Cycles to work', skillId: 'topics/interest' }]);
    await typeAndSubmit('i cycle to work');
    await add();
    expect(mockCommit).toHaveBeenCalledTimes(2);
    expect(mockDelete).not.toHaveBeenCalled();

    // Done opens the Feed, and only once the sheet has gone (iOS drops what opens over a closing Modal).
    resetPendingPage();
    const sheetAtJump: unknown[] = [];
    const unsubscribe = usePendingPageStore.subscribe((s) => {
        if (s.request) sheetAtJump.push(useAppSheet.getState().sheet);
    });
    await act(async () => fireEvent.press(await footer('sheet-fact-done')));
    await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
    unsubscribe();
    expect(usePendingPageStore.getState().request?.page).toBe('feed');
    expect(sheetAtJump).toEqual([null]);
    expect(screen.queryByTestId('sheet-fact')).toBeNull();
    expect(mockDelete).not.toHaveBeenCalled();
});

it('closing before Add saves nothing, and the sheet can open again once gone', async () => {
    await render(tree());
    await act(async () => openAddFactSheet());
    await typeAndSubmit('i teach at a school');
    await screen.findByTestId('fact-choice-add-0', undefined, { timeout: 4000 });
    await act(async () => fireEvent.press(screen.getByTestId('sheet-fact-scrim', { includeHiddenElements: true })));

    await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
    expect(mockCommit).not.toHaveBeenCalled();
    expect(usePendingPageStore.getState().request).toBeNull();
    await act(async () => openAddFactSheet());
    expect(await screen.findByTestId('onboarding-fact-input')).toBeTruthy();
    expect(input().props.value).toBe('');
});
