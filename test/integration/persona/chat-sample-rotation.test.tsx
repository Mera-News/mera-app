// The example profile on an empty page changes one fact at a time (owner, canvas C); with motion off the
// whole set fades slowly instead. Screen readers keep the first set, so nothing is read over and over.
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';

import en from '@/lib/locales/en.json';
import ChatSample from '@/components/custom/floating-chat/ChatSample';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { initI18nEn } from '@/test/helpers';

const mockMotion = { allowed: true };
const mockTranslate = jest.fn<Promise<string | null>, [string]>();
jest.mock('@/lib/translation-service', () => ({
    ...jest.requireActual('@/lib/translation-service'),
    translateText: (text: string) => mockTranslate(text),
}));
const mockWindow = { fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
    __esModule: true,
    default: () => ({ width: 375, height: 812, scale: 3, fontScale: mockWindow.fontScale }),
}));
jest.mock('@/lib/motion-gate', () => ({
    ...jest.requireActual('@/lib/motion-gate'),
    useMotionAllowed: () => mockMotion.allowed,
}));
let mockSet = 0;
jest.mock('@/components/custom/floating-chat/chat-samples', () => ({
    ...jest.requireActual('@/components/custom/floating-chat/chat-samples'),
    sampleStories: () => {
        const set = mockSet++;
        return [0, 1, 2, 3, 4, 5].map((i) => `set${set} line${i}`);
    },
}));

const lines = () => screen.getAllByTestId('chat-sample-line', { includeHiddenElements: true }).map((n) => n.props.children);
const label = () => screen.getByTestId('chat-sample').props.accessibilityLabel;
const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

beforeAll(initI18nEn);
beforeEach(() => {
    jest.useFakeTimers();
    mockSet = 0;
    mockMotion.allowed = true;
    mockWindow.fontScale = 1;
    mockTranslate.mockReset();
    useAppLanguageStore.setState({ appLanguage: 'en' });
});
afterEach(() => jest.useRealTimers());

it.each([
    ['the phone cannot translate', () => Promise.resolve(null)],
    ['the translator never answers', () => new Promise<string | null>(() => {})],
])('shows the English example when %s, and does not ask over and over', async (_, answer) => {
    useAppLanguageStore.setState({ appLanguage: 'ar' });
    mockTranslate.mockImplementation(answer);
    await render(<ChatSample kind="stories" />);
    await wait(2100);
    expect(lines()).toHaveLength(6);
    for (const line of lines()) expect(line).toMatch(/^set\d line\d$/);
    // The set on screen and at most the next one: a failure starts no new ask.
    expect(mockTranslate.mock.calls.length).toBeLessThanOrEqual(12);
});

it('at large text every line has one size and may wrap, and the growth is capped', async () => {
    mockWindow.fontScale = 3.1;
    await render(<ChatSample kind="stories" />);
    await wait(1);
    for (const line of screen.getAllByTestId('chat-sample-line', { includeHiddenElements: true })) {
        expect(line.props).toMatchObject({ numberOfLines: 2, adjustsFontSizeToFit: false, maxFontSizeMultiplier: 1.4 });
    }
    expect(screen.getByText('Example stories', { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(1.4);
});

it('changes one fact every 1.8 s, so each stays 10.8 s, and keeps what it told a screen reader', async () => {
    const view = await render(<ChatSample kind="stories" />);
    await wait(1);
    const first = [0, 1, 2, 3, 4, 5].map((i) => `set0 line${i}`);
    expect(lines()).toEqual(first);
    const spoken = label();
    await wait(1700);
    expect(lines()).toEqual(first);
    await wait(100);
    expect(lines()).toEqual(['set0 line0', 'set0 line1', 'set0 line2', 'set1 line3', 'set0 line4', 'set0 line5']);
    await wait(1800 * 5);
    expect(lines()).toEqual([0, 1, 2, 3, 4, 5].map((i) => `set1 line${i}`));
    await wait(1800);
    expect(lines()[3]).toBe('set2 line3');
    expect(label()).toBe(spoken);
    await view.unmount();
    // Unmounted, nothing keeps cycling.
    const made = mockSet;
    await wait(60_000);
    expect(mockSet).toBe(made);
});

it('with motion off the whole set changes together, every 8 s', async () => {
    mockMotion.allowed = false;
    await render(<ChatSample kind="stories" />);
    await wait(1);
    await wait(7900);
    expect(lines()[3]).toBe('set0 line3');
    await wait(200);
    expect(lines()).toEqual([0, 1, 2, 3, 4, 5].map((i) => `set1 line${i}`));
});

it('the profile example is the About me set: a setup starter and one of its endings, in the app language', async () => {
    await render(<ChatSample kind="profile" />);
    await wait(1);
    const { starters, starterEnds } = en.sheets;
    const all = Object.entries(starterEnds).flatMap(([key, ends]) =>
        Object.values(ends).map((end) => starters[key as keyof typeof starters].replace('{blank}', end)),
    );
    expect(lines()).toHaveLength(6);
    for (let i = 0; i < 6; i++) {
        for (const line of lines()) expect(all).toContain(line);
        expect(new Set(lines()).size).toBe(6);
        await wait(1800);
    }
    expect(mockTranslate).not.toHaveBeenCalled();
});
