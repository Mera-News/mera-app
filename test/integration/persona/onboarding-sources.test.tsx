// "I read" registers the floating Continue: off with no source picked, on after a pick.
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { render, screen } from '@testing-library/react-native';

import { ContinueContext, type ContinueAction } from '@/components/custom/onboarding/flow/continue';
import SourcesStep from '@/components/custom/onboarding/steps/SourcesStep';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? <View>{children}</View> : null) };
});

const NEWS = { groups: [], anyLoading: false, retry: () => undefined, shownHeadlineTitles: () => [] };
let action: ContinueAction | null = null;
const registry = { set: (next: ContinueAction | null) => { action = next; } };
const onDone = jest.fn();
const open = (sources: number) =>
    render(
        <GestureHandlerRootView>
            <ContinueContext.Provider value={registry}>
                <SourcesStep userId="user-1" counts={{ country: 'NL', follows: 3, facts: 3, sources }} news={NEWS} onDone={onDone} />
            </ContinueContext.Provider>
        </GestureHandlerRootView>,
    );

beforeAll(initI18nEn);
beforeEach(() => {
    action = null;
    onDone.mockClear();
});

it('Continue is off with no source picked', async () => {
    await open(0);
    expect(action?.enabled).toBe(false);
});

it('Continue is on after a pick and moves on', async () => {
    await open(1);
    expect(action?.enabled).toBe(true);
    action?.onPress();
    expect(onDone).toHaveBeenCalledTimes(1);
});

it('the sentence reads "Publications I trust" with the blank showing "a publication"', async () => {
    await open(0);
    expect(screen.getByText('Publications I trust', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByPlaceholderText('a publication')).toBeTruthy();
});
