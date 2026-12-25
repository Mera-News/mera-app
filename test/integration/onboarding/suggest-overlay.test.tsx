// A small phone's suggestion list shows whole rows: a town row is taller than a country row.
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { View } from 'react-native';
import SuggestOverlay from '@/components/custom/onboarding/parts/SuggestOverlay';

jest.mock('@/components/custom/onboarding/flow/tight', () => ({ isTight: () => true }));

it('is as tall as its first two rows, whatever their heights', async () => {
    await render(
        <SuggestOverlay anchor={null} testID="list">
            <View key="country" />
            <View key="town" />
            <View key="next" />
        </SuggestOverlay>,
    );
    for (const [i, height] of [44, 60, 60].entries()) {
        await fireEvent(screen.getByTestId(`list-row-${i}`), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height } } });
    }
    expect(screen.getByTestId('list-scroll')).toHaveStyle({ maxHeight: 104 });
});
