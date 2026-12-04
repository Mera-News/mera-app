// Continue waits for the page's news, so it mounts seconds after a pick. By then RN's Keyboard can still
// say "visible" with the last shown height (a late keyboardDidShow, or a didHide that never came), and
// the pill read that and floated one keyboard height up over the cards. It now rides the keyboard's
// real frame (KeyboardStickyView), so with the keyboard down it sits on the bottom edge whatever RN says.
import { Keyboard, StyleSheet } from 'react-native';
import React from 'react';
import { render, screen } from '@testing-library/react-native';

jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({
    ...jest.requireActual('react-native-safe-area-context'),
    useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));

import ContinueButton from '@/components/custom/onboarding/parts/ContinueButton';

afterEach(() => jest.restoreAllMocks());

it('sits on the bottom edge when RN still reports a stale keyboard at mount', async () => {
    jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
    jest.spyOn(Keyboard, 'metrics').mockReturnValue({ screenX: 0, screenY: 492, width: 390, height: 352 });

    await render(<ContinueButton label="Continue" enabled onPress={() => undefined} />);

    const style = StyleSheet.flatten(screen.getByTestId('onboarding-continue-wrap').props.style);
    expect(style.bottom).toBe(34 + 16);
});

it('takes the inset back while the keyboard is open, so the pill rides 16 pt above it', async () => {
    await render(<ContinueButton label="Continue" enabled onPress={() => undefined} />);
    expect(screen.getByTestId('onboarding-continue-wrap').props.offset).toEqual({ closed: 0, opened: 34 });
});
