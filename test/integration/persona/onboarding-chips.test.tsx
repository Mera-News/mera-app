// Onboarding's chips (the topics Mera will track under a fact) show in the app language: each label goes
// through the app's translator for model text, as the chat's topic chips do. The translator is faked at
// its component edge; the label text itself is passed unchanged (it stays the retrieval key).
import React from 'react';
import { render, screen } from '@testing-library/react-native';

import Chips from '@/components/custom/onboarding/parts/Chips';

jest.mock('@/components/custom/TranslatableDynamic', () => ({
    __esModule: true,
    default: ({ text }: { text: string }) => {
        const { Text: RNText } = jest.requireActual('react-native');
        return <RNText>{`hi:${text}`}</RNText>;
    },
}));

it('read-only and pickable chips both show their label translated', async () => {
    await render(<Chips items={[{ key: 't1', label: 'NYC subway delays' }]} />);
    expect(screen.getByText('hi:NYC subway delays')).toBeTruthy();
    await render(<Chips items={[{ key: 't2', label: 'New York housing policy' }]} onPress={() => undefined} />);
    expect(screen.getByText('hi:New York housing policy')).toBeTruthy();
});
