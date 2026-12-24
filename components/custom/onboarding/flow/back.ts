// Back during onboarding (decision 17): it first closes what is open on the step (a
// dropdown, the hour wheel, the pick-the-right-one view), and only then goes to the previous step.
// The keyboard is not one of them: it closes with either, so it never costs a second tap (owner).
// A step registers a closer while its overlay is open; the newest closer runs first.
import { createContext, useContext, useEffect, useRef } from 'react';

export type BackCloser = () => void;

export interface BackRegistry {
    push(closer: BackCloser): () => void;
}

export function createBackRegistry(): BackRegistry & { closeTop(): boolean } {
    const stack: BackCloser[] = [];
    return {
        push(closer) {
            stack.push(closer);
            return () => {
                const i = stack.lastIndexOf(closer);
                if (i >= 0) stack.splice(i, 1);
            };
        },
        closeTop() {
            const top = stack.pop();
            if (!top) return false;
            top();
            return true;
        },
    };
}

export const OnboardingBackContext = createContext<BackRegistry | null>(null);

/** While `open`, Back closes this overlay instead of leaving the step. */
export function useCloseOnBack(open: boolean, close: BackCloser): void {
    const registry = useContext(OnboardingBackContext);
    const closeRef = useRef(close);
    useEffect(() => {
        closeRef.current = close;
    });
    useEffect(() => {
        if (!open || !registry) return;
        return registry.push(() => closeRef.current());
    }, [open, registry]);
}
