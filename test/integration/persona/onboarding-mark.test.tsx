// The Mera mark in first launch and onboarding (owner): big and moving on the disclaimer, the sign-in
// gate and onboarding's loading states.
import React from 'react';
import { render, screen } from '@testing-library/react-native';

import LoggedInIndex from '@/app/logged-in/index';
import LoadingMark from '@/components/custom/onboarding/mark/LoadingMark';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({
    __esModule: true,
    default: () => {
        const { View } = jest.requireActual('react-native');
        return <View testID="mera-logo" />;
    },
}));
jest.mock('@/components/custom/auth/useLoggedInGate', () => ({ useLoggedInGate: () => ({ wipeFailed: false, handleRetry: jest.fn() }) }));
jest.mock('@/components/custom/auth/LaunchLogo', () => ({
    __esModule: true,
    default: (props: { working: boolean }) => {
        const { View } = jest.requireActual('react-native');
        return <View testID={`launch-logo-${props.working ? 'working' : 'calm'}`} />;
    },
}));

// The mark is hidden from screen readers, so every query here includes hidden elements.
const hidden = { includeHiddenElements: true };
const marks = () => screen.queryAllByTestId('mera-logo', hidden);
beforeAll(initI18nEn);

it('the sign-in gate draws the big working launch logo', async () => {
    await render(<LoggedInIndex />);
    expect(screen.getByTestId('launch-logo-working', hidden)).toBeTruthy();
});

it('onboarding’s loading mark is the same big working launch logo, never a small still one', async () => {
    await render(<LoadingMark />);
    expect(screen.getByTestId('launch-logo-working', hidden)).toBeTruthy();
    expect(marks()).toHaveLength(0);
});
