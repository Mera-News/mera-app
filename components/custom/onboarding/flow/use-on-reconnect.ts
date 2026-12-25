// What failed for want of a connection is tried again when the phone is back: setup has no pull to
// refresh on most of it.
import { useEffect, useRef } from 'react';

import { useNetworkStore } from '@/lib/stores/network-store';

/** Runs `again` each time the phone comes back online while `waiting`. */
export function useOnReconnect(waiting: boolean, again: () => void): void {
    const run = useRef(again);
    useEffect(() => {
        run.current = again;
    });
    useEffect(() => {
        if (!waiting) return undefined;
        return useNetworkStore.subscribe((s, prev) => {
            if (s.isConnected && !prev.isConnected) run.current();
        });
    }, [waiting]);
}
