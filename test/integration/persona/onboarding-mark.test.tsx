// The Mera mark in first launch and onboarding (owner): only on the disclaimer (small), Meet Mera and
// the message screens (big); none on the question steps; at most one on screen; and the sign-in gate
// holds it still where the disclaimer's stood.
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import LoggedInIndex from '@/app/logged-in/index';
import { forgetMarkSpot, lastMarkSpot, rememberMarkSpot } from '@/components/custom/onboarding/mark/mark-store';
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
    default: () => {
        const { View } = jest.requireActual('react-native');
        return <View testID="launch-logo" />;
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
beforeEach(() => forgetMarkSpot());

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

describe('the sign-in gate', () => {
    it('straight after the disclaimer it holds the mark still where it stood, on the flat base', async () => {
        rememberMarkSpot({ x: 175, y: 280, size: 40 });
        await render(<LoggedInIndex />);
        expect(screen.getByTestId('gate-still-mark', hidden)).toBeTruthy();
        expect(screen.queryByTestId('launch-logo', hidden)).toBeNull();
        expect(marks()).toHaveLength(1);
    });

    it('any other arrival keeps the launch logo', async () => {
        await render(<LoggedInIndex />);
        expect(screen.getByTestId('launch-logo', hidden)).toBeTruthy();
        expect(screen.queryByTestId('gate-still-mark', hidden)).toBeNull();
    });

    it('onboarding’s finish forgets the spot', () => {
        rememberMarkSpot({ x: 175, y: 280, size: 40 });
        forgetMarkSpot();
        expect(lastMarkSpot()).toBeNull();
    });
});
