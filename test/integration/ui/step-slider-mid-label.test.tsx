// A StepSlider with a middle label draws three legend texts and no drag bubble text.
import { render } from '@testing-library/react-native';
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StepSlider } from '@/components/ui/step-slider';

const props = {
    min: 0,
    max: 2,
    step: 1,
    onChange: jest.fn(),
    formatValue: (v: number) => ['Low', 'Medium', 'High'][v],
    lowLabel: 'Low',
    highLabel: 'High',
    accessibilityLabel: 'Feed level',
    testID: 'slider',
};

const mount = (extra: object) =>
    render(
        <GestureHandlerRootView>
            <StepSlider value={1} {...props} {...extra} />
        </GestureHandlerRootView>,
    );

describe('StepSlider midLabel', () => {
    it('draws Low, Medium and High, and the screen reader hears the chosen one', async () => {
        const view = await mount({ midLabel: 'Medium' });
        expect(view.getByText('Low', { includeHiddenElements: true })).toBeTruthy();
        expect(view.getByText('Medium', { includeHiddenElements: true })).toBeTruthy();
        expect(view.getByText('High', { includeHiddenElements: true })).toBeTruthy();
        expect(view.getByTestId('slider').props.accessibilityValue).toEqual({ text: 'Medium' });
    });

    it('has no bubble text: a fixed 52pt bubble would clip a translated Medium', async () => {
        const view = await mount({ midLabel: 'Medium' });
        expect(view.queryByTestId('slider-bubble', { includeHiddenElements: true })).toBeNull();
    });

    it('without midLabel the legend keeps its two ends', async () => {
        const view = await mount({});
        expect(view.queryByText('Medium', { includeHiddenElements: true })).toBeNull();
        expect(view.getByTestId('slider-bubble', { includeHiddenElements: true })).toBeTruthy();
    });
});
