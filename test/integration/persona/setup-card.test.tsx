// The question card sits at one place over a screen and in a sheet, and a sheet's card keeps the words it
// opened with.
import { render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

let mockAdded = 0;
jest.mock('@/components/custom/setup/use-setup-added', () => ({ useSetupAdded: () => mockAdded }));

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
