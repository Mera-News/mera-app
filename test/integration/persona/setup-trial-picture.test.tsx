// The trial page's picture moves only if Reanimated can see the clock: it subscribes a style to the shared
// values found in the worklet's closure, and does not look inside a function the worklet calls. A style that
// reads the clock through one is computed once, at time zero, and never again.
import React from 'react';
import * as Reanimated from 'react-native-reanimated';
import { render } from '@testing-library/react-native';

import { Cue, TrialField, TrialGroup } from '@/components/custom/onboarding/parts/TrialPicture';

it('every moving part of the trial picture reads the clock itself', async () => {
    const clock = { value: 0, get: () => 0, set: () => undefined } as unknown as Reanimated.SharedValue<number>;
    const spy = jest.spyOn(Reanimated, 'useAnimatedStyle');
    await render(
        <>
            <TrialField clock={clock} width={402} height={432} numberY={200} />
            <TrialGroup clock={clock} group="news" width={402} />
            <TrialGroup clock={clock} group="ai" width={402} />
            <Cue clock={clock} from={0}>
                {null}
            </Cue>
        </>,
    );
    expect(spy).toHaveBeenCalled();
    const blind = spy.mock.calls.filter(([updater]) => !Object.values((updater as { __closure?: object }).__closure ?? {}).includes(clock));
    expect(blind).toEqual([]);
});
