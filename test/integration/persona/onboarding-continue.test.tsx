// The floating Continue's seam: a step registers what Continue does; the flow reads it. The latest
// onPress runs without re-registering, and unmounting the step clears it.
import React from 'react';
import { render } from '@testing-library/react-native';

import { ContinueContext, useContinue, type ContinueAction } from '@/components/custom/onboarding/flow/continue';

function Step({ enabled, onPress }: { enabled: boolean; onPress: () => void }) {
    useContinue({ enabled, onPress });
    return null;
}

it('registers the step’s action, runs its latest onPress, and clears on unmount', async () => {
    let current: ContinueAction | null = null;
    const registry = { set: jest.fn((a: ContinueAction | null) => void (current = a)) };
    const first = jest.fn();
    const second = jest.fn();
    const wrap = (el: React.ReactElement) => <ContinueContext.Provider value={registry}>{el}</ContinueContext.Provider>;

    const view = await render(wrap(<Step enabled={false} onPress={first} />));
    expect(current).toMatchObject({ enabled: false });

    await view.rerender(wrap(<Step enabled onPress={second} />));
    expect(current).toMatchObject({ enabled: true });
    current!.onPress();
    expect(second).toHaveBeenCalled();
    expect(first).not.toHaveBeenCalled();

    await view.unmount();
    expect(current).toBeNull();
});
