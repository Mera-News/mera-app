// How a screen names a publication: in the app language, or its own name where an article's
// Show original is on. Display only: the raw name stays the key for writes and filters.

import {
    usePublicationDisplayStore,
    useShownPublication,
} from '@/lib/stores/publication-display-store';
import { useCallback, useEffect } from 'react';

/** `original` is an article's own toggle; the publication's own name is only asked for while it is on. */
export function usePublicationName(name: string, original = false): string {
    return useShownPublication(name, original);
}

/**
 * The shown name of every entry of a list, in one batch: rows not drawn yet are shared and searched
 * too. Returns how to read one, for a share text built outside the rows.
 */
export function usePublicationNames(names: readonly string[]): (name: string) => string {
    const shown = usePublicationDisplayStore((s) => s.names);
    useEffect(() => {
        for (const n of names) usePublicationDisplayStore.getState().request(n);
    }, [names]);
    return useCallback((n: string) => shown[n] || n, [shown]);
}
