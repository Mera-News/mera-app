// Whether the keyboard is on screen. While it is, the news area hides and the step's suggestions
// take the space (decision 16). iOS reports the change before it animates, Android only after.
import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

export function useKeyboardUp(): boolean {
    const [up, setUp] = useState(() => Keyboard.isVisible());
    useEffect(() => {
        const show = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
        const hide = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
        const subs = [Keyboard.addListener(show, () => setUp(true)), Keyboard.addListener(hide, () => setUp(false))];
        return () => subs.forEach((s) => s.remove());
    }, []);
    return up;
}
