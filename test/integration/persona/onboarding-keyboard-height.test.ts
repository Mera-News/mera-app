// A step dismisses the keyboard and registers Continue in the same tick, so ContinueButton mounts
// mid-dismiss and never sees keyboardWillHide. Without the did* listeners it kept the stale height
// and floated in the middle of the screen over the headline cards.
import { Keyboard } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';

import { useKeyboardHeight } from '@/components/custom/onboarding/flow/use-keyboard-up';

type Handler = (e: { endCoordinates: { height: number } }) => void;
const listeners: Record<string, Handler[]> = {};

beforeEach(() => {
    for (const k of Object.keys(listeners)) delete listeners[k];
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, handler: Handler) => {
        (listeners[event] ??= []).push(handler);
        return { remove: () => void listeners[event].splice(listeners[event].indexOf(handler), 1) };
    }) as never);
});

afterEach(() => jest.restoreAllMocks());

async function emit(event: string, height = 0) {
    await act(async () => (listeners[event] ?? []).forEach((h) => h({ endCoordinates: { height } })));
}

it('drops a height the hook started with when only the did* hide event is left to catch', async () => {
    // Mounted mid-dismiss: still "visible" with metrics, and willHide already fired before mount.
    jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
    jest.spyOn(Keyboard, 'metrics').mockReturnValue({ screenX: 0, screenY: 552, width: 393, height: 300 });

    const { result } = await renderHook(() => useKeyboardHeight());
    await act(async () => {});
    expect(result.current).toBe(300);

    await emit('keyboardDidHide');
    expect(result.current).toBe(0);
});

it('still reports a height the moment the keyboard is about to show', async () => {
    jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false);

    const { result } = await renderHook(() => useKeyboardHeight());
    await act(async () => {});

    await emit('keyboardWillShow', 291);
    expect(result.current).toBe(291);
});
