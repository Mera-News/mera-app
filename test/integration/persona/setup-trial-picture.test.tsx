// The trial page's picture moves only if Reanimated can see the clock: it subscribes a style to the shared
// values found in the worklet's closure, and does not look inside a function the worklet calls. A style that
// reads the clock through one is computed once, at time zero, and never again.
import React from 'react';
import * as Reanimated from 'react-native-reanimated';
import { render } from '@testing-library/react-native';

import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import * as motionGate from '@/lib/motion-gate';

import { Cue, TrialField, TrialGroup, useTrialClock } from '@/components/custom/onboarding/parts/TrialPicture';

it('every moving part of the trial picture reads the clock itself', async () => {
    const clock = { value: 0, get: () => 0, set: () => undefined } as unknown as Reanimated.SharedValue<number>;
    const spy = jest.spyOn(Reanimated, 'useAnimatedStyle');
    await render(
        <>
            <TrialField clock={clock} width={402} height={432} />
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

it('gathers the points from the other side in a right-to-left language', async () => {
    const at = async (appLanguage: string) => {
        useAppLanguageStore.setState({ appLanguage });
        const clock = { get: () => 0, set: () => undefined } as unknown as Reanimated.SharedValue<number>;
        const spy = jest.spyOn(Reanimated, 'useAnimatedStyle');
        const view = await render(<TrialGroup clock={clock} group="news" width={402} />);
        const style = (spy.mock.calls[0][0] as () => { transform: { translateX?: number }[] })();
        await view.unmount();
        spy.mockRestore();
        return style.transform[0].translateX!;
    };
    const ltr = await at('en');
    expect(await at('ar')).toBeCloseTo(-ltr);
    useAppLanguageStore.setState({ appLanguage: 'en' });
});

it('with Reduce Motion nothing is timed: the picture is finished at once', async () => {
    const motion = jest.spyOn(motionGate, 'useMotionAllowed').mockReturnValue(false);
    const timing = jest.spyOn(Reanimated, 'withTiming');
    const Probe = () => {
        useTrialClock();
        return null;
    };
    await render(<Probe />);
    expect(timing).not.toHaveBeenCalled();
    motion.mockReturnValue(true);
    await render(<Probe />);
    expect(timing).toHaveBeenCalled();
    motion.mockRestore();
    timing.mockRestore();
});
