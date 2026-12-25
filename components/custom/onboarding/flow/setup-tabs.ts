// The setup answers as Explore tabs, over the rows Explore already reads: no store of its own.
import type { ExplorePage } from '@/components/custom/explore/use-explore-pages';
import type { PageId } from '@/components/custom/nav/page-registry';
import type { FollowablePublication } from '@/components/custom/publication-preferences/follow-publication';

export interface SetupTabs {
    /** Display order, World last. */
    readonly pages: readonly ExplorePage[];
    readonly activeId: PageId;
    /** Alpha-3 Places, for the lists, as WorldPages passes them. */
    readonly countries: readonly string[];
    readonly loaded: boolean;
    open(id: PageId): void;
    /** False: not saved. */
    addCountry(alpha2: string, opts: { home: boolean }): Promise<boolean>;
    addPublication(pub: FollowablePublication): Promise<boolean>;
    remove(id: PageId): Promise<void>;
}
