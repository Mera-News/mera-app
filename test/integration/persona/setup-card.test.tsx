// The question card sits at one place over a screen and in a sheet, and a sheet's card keeps the words it
// opened with.
import { render, screen } from '@testing-library/react-native';
import i18next from 'i18next';
import React from 'react';
import { AccessibilityInfo, Dimensions, ScrollView, StyleSheet } from 'react-native';

let mockAdded = 0;
jest.mock('@/components/custom/setup/use-setup-added', () => ({ useSetupAdded: () => mockAdded }));

import { SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';
import SetupCard from '@/components/custom/setup/SetupCard';
import { beginSetup, endSetup, setSetupStep } from '@/lib/setup/setup-store';
import { initI18nEn } from '@/test/helpers';

const style = () => StyleSheet.flatten(screen.getByTestId('setup-card').props.style);
const line = () => screen.getByTestId('setup-card-line').props.children as string;

beforeAll(async () => {
    await initI18nEn();
});

beforeEach(() => {
    mockAdded = 0;
    beginSetup('user-1');
    setSetupStep('follow');
});

afterEach(() => endSetup());

it('keeps one place from the window bottom, over a screen and in a sheet', async () => {
    const view = await render(<SetupCard />);
    const floating = style();
    await view.unmount();
    await render(<SetupCard inSheet />);
    expect(floating.position).toBe('absolute');
    expect(style()).toEqual(floating);
});

it('in a sheet, keeps the count of its opening', async () => {
    const view = await render(<SetupCard inSheet />);
    const asked = line();
    mockAdded = 1;
    await view.rerender(<SetupCard inSheet />);
    expect(line()).toBe(asked);
});

it('over a screen, follows the count', async () => {
    const view = await render(<SetupCard />);
    const asked = line();
    mockAdded = 1;
    await view.rerender(<SetupCard />);
    expect(line()).not.toBe(asked);
});

it('points at the open tab once something is added, never from a sheet', async () => {
    mockAdded = 1;
    const view = await render(<SetupCard />);
    const arrow = StyleSheet.flatten(screen.getByTestId('setup-card-arrow', { includeHiddenElements: true }).props.style);
    // Stories is the second of the five tabs.
    expect(arrow.left).toBeGreaterThan(0);
    expect(arrow.left).toBeLessThan(Dimensions.get('window').width / 2);
    await view.unmount();
    await render(<SetupCard inSheet />);
    expect(screen.queryByTestId('setup-card-arrow', { includeHiddenElements: true })).toBeNull();
});

it('draws no arrow before anything is added', async () => {
    await render(<SetupCard />);
    expect(screen.queryByTestId('setup-card-arrow', { includeHiddenElements: true })).toBeNull();
});

it('sets the words 30 apart, and 33 apart in a script that needs the room', async () => {
    const view = await render(<SetupCard />);
    const apart = () => StyleSheet.flatten(screen.getByTestId('setup-card-line').props.style).lineHeight;
    expect(apart()).toBe(30);
    await view.unmount();
    i18next.addResource('en', 'translation', 'onboarding.v2.card.stories', 'कहानी');
    await render(<SetupCard />);
    expect(apart()).toBe(33);
});

it('grows its words and button no more than a sheet does', async () => {
    setSetupStep('facts');
    await render(<SetupCard />);
    for (const text of [screen.getByTestId('setup-card-line'), screen.getByText(/finds and reads/), screen.getByText('Continue')]) {
        expect(text.props.maxFontSizeMultiplier).toBe(SHEET_MAX_SCALE);
    }
});

it('shows each new message from its top', async () => {
    const { scrollTo } = ScrollView.prototype as unknown as { scrollTo: jest.Mock };
    const view = await render(<SetupCard />);
    scrollTo.mockClear();
    mockAdded = 1;
    await view.rerender(<SetupCard />);
    expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: false });
});

it('takes a new question to the screen reader, and reads new words out on iPhone', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
    const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const view = await render(<SetupCard />);
    expect(focus).toHaveBeenCalledWith(expect.anything(), 'focus');
    expect(say).not.toHaveBeenCalled();
    mockAdded = 1;
    await view.rerender(<SetupCard />);
    expect(say).toHaveBeenCalledWith(line());
    expect(focus).toHaveBeenCalledTimes(1);
});
