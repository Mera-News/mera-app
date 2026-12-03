import { useStarredPublicationsStore } from '@/components/custom/cards/starred-publications';
import { reconcileKept } from '@/lib/browser/browser-state';
import { useUserGeoLanguageContext } from '@/lib/user-context/user-geo-language-context';
import { useEffect } from 'react';

/** Keeps the star set equal to `preferredPublications` (More from + Subscribed),
 *  and wipes browser data of sites that are no longer starred.
 *  The context hook re-reads on every tag or subscription change. */
export function useStarredPublicationsSync(): void {
    const ctx = useUserGeoLanguageContext();
    useEffect(() => {
        const names = ctx?.preferredPublications ?? new Set<string>();
        useStarredPublicationsStore.setState({ names });
        // Only once the context has loaded: an empty set wipes every kept site.
        if (ctx) reconcileKept(names).catch(() => {});
    }, [ctx]);
}
