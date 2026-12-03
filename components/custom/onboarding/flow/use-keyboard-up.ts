// The keyboard's height, 0 while it is down. While it is up the news area hides and the step's
// suggestions take the space, padded by this much so they can scroll above it (decision 16).
// iOS reports the change before it animates, Android only after.
import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';

export function useKeyboardHeight(): number {
    const [height, setHeight] = useState(() => (Keyboard.isVisible() ? (Keyboard.metrics()?.height ?? 0) : 0));
    useEffect(() => {
        // Both will* and did* on both platforms: a component that mounts mid-dismiss (the Continue
        // button, registered in the same tick as Keyboard.dismiss()) misses willHide entirely and
        // would keep the stale height forever; didHide lands after the listeners attach.
        const subs = [
            Keyboard.addListener('keyboardWillShow', (e) => setHeight(e.endCoordinates.height)),
            Keyboard.addListener('keyboardDidShow', (e) => setHeight(e.endCoordinates.height)),
            Keyboard.addListener('keyboardWillHide', () => setHeight(0)),
            Keyboard.addListener('keyboardDidHide', () => setHeight(0)),
        ];
        return () => subs.forEach((s) => s.remove());
    }, []);
    return height;
}

/** Whether the keyboard is on screen. */
export function useKeyboardUp(): boolean {
    return useKeyboardHeight() > 0;
}
