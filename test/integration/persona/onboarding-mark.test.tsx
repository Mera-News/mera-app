// The Mera mark in first launch and onboarding (owner): big and moving on the disclaimer, the sign-in
// gate, onboarding's loading states and the message screens; none on the question steps; at most one
// on screen.
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import LoggedInIndex from '@/app/logged-in/index';
import LoadingMark from '@/components/custom/onboarding/mark/LoadingMark';
import OnboardingFlow from '@/components/custom/onboarding/OnboardingFlow';
import { setSetting } from '@/lib/database/services/setting-service';
import { initI18nEn } from '@/test/helpers';

jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
jest.mock('@/components/custom/MeraLogo', () => ({
    __esModule: true,
    default: () => {
        const { View } = jest.requireActual('react-native');
        return <View testID="mera-logo" />;
    },
}));
jest.mock('@/lib/onboarding-data/background', () => ({
    startOnboardingBackgroundWork: jest.fn(),
    kickOnboardingFeedSync: jest.fn(),
    releaseCountryRowAfterSweep: jest.fn(async () => undefined),
}));
jest.mock('@/components/custom/auth/useLoggedInGate', () => ({ useLoggedInGate: () => ({ wipeFailed: false, handleRetry: jest.fn() }) }));
jest.mock('@/components/custom/auth/LaunchLogo', () => ({
    __esModule: true,
    default: (props: { size: number; working: boolean }) => {
        const { View } = jest.requireActual('react-native');
        return <View testID={`launch-logo-${props.size}-${props.working ? 'working' : 'calm'}`} />;
    },
}));

// The mark is hidden from screen readers, so every query here includes hidden elements.
const hidden = { includeHiddenElements: true };
const marks = () => screen.queryAllByTestId('mera-logo', hidden);
const openFlow = () =>
    render(
        <GestureHandlerRootView>
            <OnboardingFlow userId="user-1" onComplete={jest.fn()} />
        </GestureHandlerRootView>,
    );

beforeAll(initI18nEn);

it('a question step draws no mark', async () => {
    await setSetting('onboarding_step', 'fact1');
    await openFlow();
    await screen.findByTestId('onboarding-step-fact1');
    expect(marks()).toHaveLength(0);
});

it('the follow message draws exactly one mark', async () => {
    await setSetting('onboarding_step', 'followIntro');
    await openFlow();
    await screen.findByTestId('onboarding-follow-intro');
    expect(marks()).toHaveLength(1);
});

it('the recap draws exactly one mark', async () => {
    await setSetting('onboarding_step', 'recap');
    await openFlow();
    await screen.findByTestId('onboarding-recap');
    expect(marks()).toHaveLength(1);
});

it('the sign-in gate draws the big working launch logo', async () => {
    await render(<LoggedInIndex />);
    expect(screen.getByTestId('launch-logo-96-working', hidden)).toBeTruthy();
});

it('onboarding’s loading mark is the same big working launch logo, never a small still one', async () => {
    await render(<LoadingMark />);
    expect(screen.getByTestId('launch-logo-96-working', hidden)).toBeTruthy();
    expect(marks()).toHaveLength(0);
});
