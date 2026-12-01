// The floating Continue at the bottom of every onboarding page: the flow draws it, a step says what it
// does. A step calls useContinue with its action (or null for none); the flow provides the registry
// through ContinueContext and renders the one button. Unmounting a step clears its action.
import { createContext, useContext, useEffect, useRef } from 'react';

export type ContinueAction = {
    enabled: boolean;
    onPress: () => void;
    /** Defaults to "Continue" (onboarding.v2.top.continue). */
    label?: string;
    /** A full-width button pinned to the bottom with no shadow (Notifications), not the floating one. */
    wide?: boolean;
};

export type ContinueRegistry = { set: (action: ContinueAction | null) => void };

export const ContinueContext = createContext<ContinueRegistry | null>(null);

export function useContinue(action: ContinueAction | null): void {
    const registry = useContext(ContinueContext);
    // onPress is a fresh closure each render: keep the latest without re-registering.
    const press = useRef(action?.onPress);
    useEffect(() => {
        press.current = action?.onPress;
    });
    const has = action !== null;
    const enabled = action?.enabled ?? false;
    const label = action?.label;
    const wide = action?.wide;
    useEffect(() => {
        if (!registry) return undefined;
        registry.set(has ? { enabled, label, wide, onPress: () => press.current?.() } : null);
        return () => registry.set(null);
    }, [registry, has, enabled, label, wide]);
}
