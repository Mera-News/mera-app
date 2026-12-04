// The recap message (owner): it shows the Mera button itself, still, in place of the big animated mark, and
// its line says the reader adds more through that button. Still one mark on the screen.
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import i18n from 'i18next';

import MessageStep from '@/components/custom/onboarding/steps/MessageStep';
import { initI18nEn } from '@/test/helpers';

const mockLogo = jest.fn();
jest.mock('@/components/custom/MeraLogo', () => ({
    __esModule: true,
    default: (props: { size: number; animated?: boolean }) => {
        mockLogo(props);
        const { View } = jest.requireActual('react-native');
        return <View testID="mera-logo" />;
    },
}));

// The mark is decorative (hidden from screen readers), so queries include hidden elements.
const hidden = { includeHiddenElements: true };
const step = (mark?: 'logo' | 'button') =>
    render(<MessageStep line="line" button="Continue" onNext={jest.fn()} testID="message" buttonTestID="message-continue" mark={mark} />);

beforeAll(initI18nEn);
beforeEach(() => mockLogo.mockClear());

it('mark="button" draws a still Mera button disc, not the big animated mark', async () => {
    await step('button');
    expect(screen.getByTestId('onboarding-mera-button-picture', hidden)).toBeTruthy();
    expect(screen.getAllByTestId('mera-logo', hidden)).toHaveLength(1);
    expect(mockLogo.mock.calls.map(([p]) => p)).toEqual([expect.objectContaining({ size: 38, animated: false })]);
});

it('the other messages keep the big animated mark and no button', async () => {
    await step();
    expect(screen.queryByTestId('onboarding-mera-button-picture', hidden)).toBeNull();
    expect(mockLogo.mock.calls.map(([p]) => p)).toEqual([expect.objectContaining({ size: 96, animated: true })]);
});

it('the recap line tells the reader to tap the Mera button to add more, with no em dash', () => {
    const line = i18n.t('onboarding.v2.recap.line', { stories: '2 stories', facts: '2 facts' });
    expect(line).toContain('tap the Mera button');
    expect(line).not.toContain('—');
});
