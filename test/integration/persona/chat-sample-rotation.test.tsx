// The example profile on an empty page changes one fact at a time (owner, canvas C); with motion off the
// whole set fades slowly instead. Screen readers keep the first set, so nothing is read over and over.
import React from 'react';
import { act, render, screen } from '@testing-library/react-native';

import ChatSample from '@/components/custom/floating-chat/ChatSample';
import { initI18nEn } from '@/test/helpers';

const mockMotion = { allowed: true };
jest.mock('@/lib/motion-gate', () => ({
    ...jest.requireActual('@/lib/motion-gate'),
    useMotionAllowed: () => mockMotion.allowed,
}));
let mockSet = 0;
jest.mock('@/components/custom/floating-chat/chat-samples', () => ({
    sampleLines: () => {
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
});
afterEach(() => jest.useRealTimers());

it('changes one fact every 1.8 s, so each stays 10.8 s, and keeps what it told a screen reader', async () => {
    const view = await render(<ChatSample kind="profile" />);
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
    await render(<ChatSample kind="profile" />);
    await wait(1);
    await wait(7900);
    expect(lines()[3]).toBe('set0 line3');
    await wait(200);
    expect(lines()).toEqual([0, 1, 2, 3, 4, 5].map((i) => `set1 line${i}`));
});
