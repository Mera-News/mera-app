// The floating Continue at the bottom of every onboarding page: the flow draws it, a step says what it
// does. A step calls useContinue with its action (or null for none); the flow provides the registry
// through ContinueContext and renders the one button. Unmounting a step clears its action.
import { createContext, useContext, useEffect, useRef } from 'react';

export type ContinueAction = {
    enabled: boolean;
    onPress: () => void;
    /** What the top bar's Skip does here, when it is not leaving the page. */
    onSkip?: () => void;
    /** Defaults to "Continue" (onboarding.v2.top.continue). */
    label?: string;
    /** The app's sheets only: the footer's other button is Cancel (one step back) instead of Add another. */
    onCancel?: () => void;
    /** Cancel closes the sheet rather than stepping back, so it carries no back chevron. */
    cancelCloses?: boolean;
    /** The app's sheets only, after a NEW follow: the search text of the story just followed, so the sheet
     *  offers "Keep articles for" above its buttons. */
    keepForSearch?: string;
};

export type ContinueRegistry = { set: (action: ContinueAction | null) => void };

export const ContinueContext = createContext<ContinueRegistry | null>(null);

export function useContinue(action: ContinueAction | null): void {
    const registry = useContext(ContinueContext);
    // onPress is a fresh closure each render: keep the latest without re-registering.
    const press = useRef(action?.onPress);
    const cancel = useRef(action?.onCancel);
    const skip = useRef(action?.onSkip);
    useEffect(() => {
        press.current = action?.onPress;
        cancel.current = action?.onCancel;
        skip.current = action?.onSkip;
    });
    const has = action !== null;
    const enabled = action?.enabled ?? false;
    const label = action?.label;
    const cancels = !!action?.onCancel;
    const skips = !!action?.onSkip;
    const cancelCloses = action?.cancelCloses;
    const keepForSearch = action?.keepForSearch;
    useEffect(() => {
        if (!registry) return undefined;
        registry.set(
            has
                ? {
                      enabled,
                      label,
                      onPress: () => press.current?.(),
                      ...(skips ? { onSkip: () => skip.current?.() } : {}),
                      ...(cancels ? { onCancel: () => cancel.current?.(), cancelCloses } : {}),
                      ...(keepForSearch ? { keepForSearch } : {}),
                  }
                : null,
        );
        return () => registry.set(null);
    }, [registry, has, enabled, label, skips, cancels, cancelCloses, keepForSearch]);
}
