// The Add a fact sheet at its seam: the real host, store, tall sheet and fact step, the chat's real fact card
// and the in-memory database; the model call, the card's commit and the fact writers are faked at their seams
// (flow/deps, fact-commit), as onboarding-facts.test does. Covers what the sheet decides: the onboarding input
// with its fill-in-the-blank starts, nothing saved before Add and no onboarding slot written, Add closing the
// sheet onto About you, and a close before Add saving nothing.
import i18n from 'i18next';
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';

import AppSheetHost from '@/components/custom/sheets/AppSheetHost';
import { openAddFactSheet, useAppSheet } from '@/components/custom/sheets/sheet-store';
import { resetPendingPage, usePendingPageStore } from '@/components/custom/nav/navigate-to-page';
import FactStarters, { useStarterStarts } from '@/components/custom/sheets/FactStarters';
import * as factService from '@/lib/database/services/fact-service';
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
const starters = () => screen.getAllByTestId(/^fact-starter-\d/).map((n) => n.props.accessibilityLabel.replace(' Something for Mera to know', ''));
const lines = () => screen.getAllByTestId(/^fact-starter-\d/);
/** Endings are not in en.json until the texts are in; a test adds the ones it needs. */
const addEndings = (name: string, ends: string[]) =>
    ['a', 'b', 'c', 'd'].forEach((k, i) => i18n.addResource('en', 'translation', `sheets.starterEnds.${name}.${k}`, ends[i] ?? ''));

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(async () => {
    useAppSheet.setState({ sheet: null, closing: false });
    resetPendingPage();
    mockCommit.mockClear();
    mockCommits = 0;
    mockDelete.mockClear();
    mockWriteSlot.mockClear();
    mockClean.mockReset().mockResolvedValue([{ statement: 'Teaches at a primary school', skillId: 'topics/profession' }]);
});

it('opens with onboarding’s "What should Mera know?" blank and five fill-in-the-blank starts', async () => {
    await render(tree());
    await act(async () => openAddFactSheet());
    expect(await screen.findByText('What should Mera know?', { includeHiddenElements: true })).toBeTruthy();
    // No big hint in the blank; its words are still the field's spoken name.
    expect(input().props.placeholder).toBeUndefined();
    expect(input().props.accessibilityLabel).toContain('Something for Mera to know');
    expect(screen.queryByTestId('chat-sample')).toBeNull();
    // No home on file, so "I live in" leads.
    expect(starters()).toEqual(['I live in', 'I’m travelling to', 'I commute by', 'I have', 'Tell me about']);
    // Under the starts, one element for VoiceOver, title then subtext, and nothing to tap.
    const badge = screen.getByTestId('protocol-badge');
    expect(badge.props.accessible).toBe(true);
    expect(badge.props.accessibilityLabel).toBe('Secured with Mera Protocol, Your profile stays on your phone');
    expect(badge.props.onPress).toBeUndefined();
    // Largest text: the sentence, the blank and the badge stop growing at one cap.
    for (const node of [screen.getByText('What should Mera know?', { includeHiddenElements: true }), input(), screen.getByText('Secured with Mera Protocol', { includeHiddenElements: true })]) {
        expect(node.props.maxFontSizeMultiplier).toBe(1.4);
    }
    // A later visit's stored answer never shows: the sheet always asks for a new fact.
    expect(screen.queryByTestId('onboarding-fact-answered')).toBeNull();
});

it('a start fills the blank and keeps the rows; Mera is asked only once the reader writes past it', async () => {
    await render(tree());
    await act(async () => openAddFactSheet());
    await screen.findByTestId('fact-starters');
    await act(async () => fireEvent.press(screen.getByTestId('fact-starter-1')));
    expect(input().props.value).toBe('I’m travelling to ');
    await act(() => new Promise((r) => setTimeout(r, 900)));
    expect(mockClean).not.toHaveBeenCalled();
    expect(screen.queryByTestId('onboarding-fact-writing')).toBeNull();
    expect(screen.getByTestId('fact-starters')).toBeTruthy();
    expect(screen.queryByTestId('protocol-badge')).toBeNull();
    await fireEvent.changeText(input(), 'I’m travelling to a');
    expect(screen.queryByTestId('fact-starters')).toBeNull();
    // Cleared, they are back.
    await fireEvent.changeText(input(), '');
    expect(screen.getByTestId('fact-starters')).toBeTruthy();
});

it('changes one whole line at a time from the first change on, never a neighbour next, until every start had a turn, then rests', async () => {
    jest.useFakeTimers({ advanceTimers: false, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    try {
        for (const place of [undefined, 'Amsterdam']) {
            const view = await render(
                <FactStarters hasHome={!place} place={place} hidden={false} fieldLabel="Something for Mera to know" onPick={() => undefined} />,
            );
            const first = starters();
            const seen = new Set(first);
            let before = first;
            let last = -9;
            for (let i = 0; i < 36; i++) {
                await act(async () => jest.advanceTimersByTime(1800));
                const now = starters();
                now.forEach((s) => seen.add(s));
                const changed = now.flatMap((s, row) => (s === before[row] ? [] : [row]));
                // Two rounds of fourteen, each change a new start; then nothing moves.
                expect(changed).toHaveLength(i < 28 ? 1 : 0);
                if (changed.length) {
                    expect(Math.abs(changed[0] - last)).not.toBe(1);
                    last = changed[0];
                }
                // One or two subjects at any moment.
                const subjects = now.filter((l) => /^(Tell me about|Show me news on|I care about)/.test(l)).length;
                expect(subjects).toBeGreaterThanOrEqual(1);
                expect(subjects).toBeLessThanOrEqual(2);
                before = now;
            }
            // All fourteen, and the pinned line.
            expect(seen.size).toBe(place ? 15 : 14);
            await view.unmount();
        }
    } finally {
        jest.useRealTimers();
    }
});

it.each([
    ['a blank in the middle: only the words before it', 'At {blank} I drive', 'At a bus I drive', 'At ', 3],
    ['a blank that comes first: the words after it, the cursor in front', '{blank} is what I drive', 'a bus is what I drive', ' is what I drive', 0],
])('a tap gives the start without the ending, %s', async (_, template, shown, value, cursor) => {
    addEndings('drive', ['a bus']);
    i18n.addResource('en', 'translation', 'sheets.starters.drive', template);
    const onPick = jest.fn();
    await render(<FactStarters hasHome hidden={false} fieldLabel="Something for Mera to know" onPick={onPick} />);
    expect(screen.getAllByText(shown, { includeHiddenElements: true }).length).toBeGreaterThan(0);
    await act(async () => fireEvent.press(lines()[3]));
    expect(onPick).toHaveBeenCalledWith(value, cursor);
    addEndings('drive', []);
    i18n.addResource('en', 'translation', 'sheets.starters.drive', 'I drive {blank}');
});

it('every start alone is refused as a fact, the new ones too', async () => {
    const { result } = await renderHook(() => useStarterStarts());
    expect(result.current).toEqual(expect.arrayContaining(['I live in', 'I have', 'I drive', 'I often fly with', 'My phone is', 'I’m training for', 'I grow', 'Tell me about', 'Show me news on', 'I care about']));
    expect(result.current).toHaveLength(15);
});

it('with no home, the reader’s own place leads and goes in whole', async () => {
    addEndings('have', []);
    const onPick = jest.fn();
    await render(<FactStarters hasHome={false} place="Amsterdam" hidden={false} fieldLabel="Something for Mera to know" onPick={onPick} />);
    expect(screen.getByText('I live in Amsterdam', { includeHiddenElements: true })).toBeTruthy();
    // A start with no endings shows alone.
    expect(screen.getByText('I have', { includeHiddenElements: true })).toBeTruthy();
    expect(lines()[0].props.accessibilityLabel).toBe('I live in Amsterdam');
    expect(lines()[0].props.accessibilityHint).toBeUndefined();
    await act(async () => fireEvent.press(lines()[0]));
    expect(onPick).toHaveBeenCalledWith('I live in Amsterdam', 19);
});

it('Add saves once, closes the sheet at once and lands on About you, with no onboarding slot', async () => {
    await render(tree());
    await act(async () => openAddFactSheet());
    await typeAndSubmit('i teach at a school');
    expect(mockCommit).not.toHaveBeenCalled();
    // Done opens the page only once the sheet has gone (iOS drops what opens over a closing Modal).
    const sheetAtJump: unknown[] = [];
    const unsubscribe = usePendingPageStore.subscribe((s) => {
        if (s.request) sheetAtJump.push(useAppSheet.getState().sheet);
    });
    await screen.findByTestId('fact-choice-add-0', undefined, { timeout: 4000 });
    await act(async () => fireEvent.press(screen.getByTestId('fact-choice-add-0')));
    await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull());
    unsubscribe();

    expect(mockCommit).toHaveBeenCalledTimes(1);
    expect(mockCommit.mock.calls[0][0][0].statement).toBe('Teaches at a primary school');
    expect(usePendingPageStore.getState().request?.page).toBe('profile');
    expect(sheetAtJump).toEqual([null]);
    expect(screen.queryByTestId('sheet-fact')).toBeNull();
    expect(mockWriteSlot).not.toHaveBeenCalled();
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

it('draws no start before the facts are read, so "I live in" never flashes past a home', async () => {
    // The facts never arrive.
    await render(tree());
    const spy = jest.spyOn(factService, 'observeFacts').mockReturnValue({ subscribe: () => ({ unsubscribe: () => undefined }) } as never);
    await act(async () => openAddFactSheet());
    await screen.findByTestId('onboarding-fact-input');
    expect(screen.queryByTestId('fact-starters')).toBeNull();
    spy.mockRestore();
});

it('a screen reader gets all fourteen, still, each naming its gap', async () => {
    jest.mocked(AccessibilityInfo.isScreenReaderEnabled).mockResolvedValueOnce(true);
    await render(<FactStarters hasHome hidden={false} fieldLabel="Something for Mera to know" onPick={() => undefined} />);
    await waitFor(() => expect(starters()).toHaveLength(14));
    expect(screen.getByText('Example', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('fact-starter-0').props.accessibilityLabel).toBe('I’m travelling to Something for Mera to know');
});

it('stops the cycle as a finger lands, so a row never changes under it', async () => {
    jest.useFakeTimers({ advanceTimers: false, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    try {
        await render(<FactStarters hasHome hidden={false} fieldLabel="Something for Mera to know" onPick={() => undefined} />);
        const first = starters();
        await act(async () => void fireEvent(screen.getByTestId('fact-starter-2'), 'pressIn'));
        await act(async () => jest.advanceTimersByTime(9000));
        expect(starters()).toEqual(first);
    } finally {
        jest.useRealTimers();
    }
});
