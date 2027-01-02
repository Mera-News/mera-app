// A right-to-left language flips the layout with a restart before setup's first question, once: setup's
// real screens cannot mirror themselves. The reload is faked at the app's one restart authority.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react-native';
import { useFocusEffect, useSegments } from 'expo-router';
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import SetupHost from '@/components/custom/setup/SetupHost';
import { activeHolds, requestRestart, restartContext } from '@/lib/app-restart';
import { reportTabBarTop } from '@/lib/navigation/tab-bar';
import { beginSetup, endSetup } from '@/lib/setup/setup-store';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { initI18nEn } from '@/test/helpers';
import { settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('@/lib/app-restart', () => ({
    ...jest.requireActual('@/lib/app-restart'),
    requestRestart: jest.fn(),
    restartContext: jest.fn(),
}));
jest.mock('@/components/custom/onboarding/mark/LoadingMark', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/onboarding/steps/TrialStep', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/onboarding/steps/EndingStep', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/onboarding/flow/hot-topics', () => ({ useAppHotTopics: () => ({ rows: [], loading: false }) }));
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    warmOnboardingModels: jest.fn(),
}));
jest.mock('@/lib/onboarding-data/background', () => ({ startOnboardingBackgroundWork: jest.fn() }));
jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));

const restart = jest.mocked(requestRestart);
const booted = (wasJsRestart: boolean) => jest.mocked(restartContext).mockResolvedValue({ wasJsRestart } as never);
const card = () => screen.queryByTestId('setup-card');

async function open(language: string, again = false) {
    useAppLanguageStore.setState({ appLanguage: language });
    beginSetup('user-1', again);
    await render(React.createElement(GestureHandlerRootView, null, React.createElement(SetupHost)));
}

jest.setTimeout(30_000);
beforeAll(initI18nEn);
beforeEach(() => {
    jest.mocked(useFocusEffect).mockImplementation((effect) => React.useEffect(effect, [effect]));
    restart.mockReset();
    booted(false);
    reportTabBarTop(83, 1334);
    jest.mocked(useSegments).mockReturnValue(['logged-in', 'app_container', 'world'] as never);
});
afterEach(async () => {
    await act(async () => endSetup());
    await cleanup();
    await settleWrites();
    useAppLanguageStore.setState({ appLanguage: 'en' });
});

it('asks for one restart before the first question, with no hold of its own yet', async () => {
    let held: string[] = [];
    let refuse: () => void = () => {};
    restart.mockImplementation(() => {
        held = activeHolds();
        return new Promise<void>((resolve) => {
            refuse = resolve;
        });
    });
    await open('ar');
    await waitFor(() => expect(restart).toHaveBeenCalledWith('language'));
    expect(held).not.toContain('setup');
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));
    expect(card()).toBeNull();
    // Refused: setup goes on, and holds every later restart off.
    await act(async () => refuse());
    await waitFor(() => expect(card()).toBeTruthy());
    expect(activeHolds()).toContain('setup');
    expect(restart).toHaveBeenCalledTimes(1);
});

it.each([
    ['a start that is itself a restart', 'ar', true],
    ['a left-to-right language', 'en', false],
] as const)('asks for none on %s', async (_what, language, wasRestart) => {
    booted(wasRestart);
    await open(language);
    await waitFor(() => expect(card()).toBeTruthy());
    expect(restart).not.toHaveBeenCalled();
});

it('asks for none on a second run', async () => {
    await open('ar', true);
    await waitFor(() => expect(card()).toBeTruthy());
    expect(restart).not.toHaveBeenCalled();
});
