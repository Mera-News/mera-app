// What setup's cover leaves open, for the suites of the screens that report it.
import React from 'react';
import { View } from 'react-native';

import { useSetupHoles, type SetupHole } from '@/lib/setup/setup-store';
import { useToastQueue } from '@/lib/toast/toast-queue';

export const seen: { holes: Readonly<Record<string, SetupHole>> } = { holes: {} };
/** Rendered beside the screen. */
export function Holes() {
    const holes = useSetupHoles();
    React.useLayoutEffect(() => {
        seen.holes = holes;
    });
    return null;
}
/** How strongly each is lit, by name. */
export const lit = () => Object.fromEntries(Object.entries(seen.holes).map(([name, hole]) => [name, hole.level]));

export const measureInWindow = () => jest.mocked((View.prototype as unknown as { measureInWindow: jest.Mock }).measureInWindow);
/** The preset's hosts never answer a measure; from here every one lies at this place. */
export function measureAt(x: number, y: number, w: number, h: number) {
    seen.holes = {};
    measureInWindow().mockImplementation((cb: (...at: number[]) => void) => cb(x, y, w, h));
}

/** What every toast in the deck says. */
export const toastLines = () => useToastQueue.getState().entries.map((e) => (e.render({ id: e.id }) as React.ReactElement<{ title: string }>).props.title);
