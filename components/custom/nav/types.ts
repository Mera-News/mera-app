// The shell's contract types. Content lanes code against these: each exports
// one page-set component (FeedPages, StoriesPages, WorldPages, LibraryPages,
// YouPages)
// that renders <TabPages> with its pages and a `renderPage`.

import type { MaterialIcons } from '@expo/vector-icons';
import type React from 'react';
import type { SharedValue, useAnimatedScrollHandler } from 'react-native-reanimated';

import type { PageId, TabId } from './page-registry';

/** The tab's one collapsing header, handed to every page. Wire
 *  `scrollHandler` to the page's list `onScroll`, pad the list top by
 *  `headerHeight + gap`, and the list end by `useListEndClearance()`. */
export interface PageHeaderBinding {
  readonly scrollHandler: ReturnType<typeof useAnimatedScrollHandler>;
  readonly headerHeight: number;
  readonly hidden: SharedValue<number>;
  readonly reveal: () => void;
}

export interface PageRenderProps {
  readonly pageId: PageId;
  /** The visible page of the focused tab (and its stack's top screen). False
   *  for a warmed neighbour: no scroll ticks, polling, refresh, seen marking
   *  or tab-press handling. */
  readonly active: boolean;
  readonly header: PageHeaderBinding;
}

/** "Something new" on a pill: a dot, never a count. */
export interface PageDot {
  readonly visible: boolean;
}

export interface PagePill {
  readonly id: PageId;
  /** Resolved label (a country page passes the country name). */
  readonly label: string;
  /** Read and named in "Remove" instead of `label`, when the chip's words are not enough. */
  readonly a11yLabel?: string;
  /** Flag on a country pill; hidden from accessibility (the label names it). */
  readonly flagAlpha2?: string;
  /** Drawn where a flag would be, for a page of no country (World). */
  readonly emoji?: string;
  /** A glyph before the label (Feed, Stories; a publication chip's newspaper). */
  readonly icon?: keyof typeof MaterialIcons.glyphMap;
  /** Always the row's first chip: it is not dragged, and nothing goes before it. */
  readonly fixed?: boolean;
  /** No chip: the page shows, its name does not (an Explore side with no tabs yet). */
  readonly hidden?: boolean;
  /** Called inside a per-pill component keyed by `id`, so reordering never
   *  changes hook order. Must be a hook (named use...). */
  readonly useDot?: () => PageDot;
}

export interface ArrangeCountryOption {
  readonly alpha2: string;
  readonly name: string;
}

export interface TabPagesProps {
  readonly tab: TabId;
  /** Ordered. Keys are page ids, so a reorder or a World add/remove never
   *  remounts a page that stays. */
  readonly pages: readonly PagePill[];
  readonly renderPage: (props: PageRenderProps) => React.ReactNode;
  /** Which set `pages` is, for a tab with more than one (Explore's sides). Each remembers its open page. */
  readonly group?: string;
  /** The pages are the real ones: the page on screen stays when they are put in another order. */
  readonly settled?: boolean;
  /** The reader tapped or swiped to a page, or scrolled the news. */
  readonly onPick?: () => void;
  /** Explore: the width a tooltip covers at the chip row's end. */
  readonly endClear?: number;
  /** Setup's questions here: what its cover leaves open. The Feed's own question opens the page by itself. */
  readonly uncovered?: { readonly chips: boolean; readonly page: boolean };
  /** Explore: the header's top row, over the chips. */
  readonly top?: React.ReactNode;
  /** Explore: chips a long press can remove (× on the chip). World never is. */
  readonly removablePage?: (id: PageId) => boolean;
  readonly onRemovePage?: (id: PageId) => void;
  /** Explore: a held chip can be dragged; called with the new order on the drop. */
  readonly onReorderPages?: (ids: PageId[]) => void;
  /** Explore, while its add field stands in `top`: its matches, drawn from the header's bottom edge. A tap on
   *  the page, another group and leaving the tab all call `onClose`. */
  readonly adding?: { readonly onClose: () => void; readonly list: (headerHeight: number) => React.ReactNode };
  /** Drawn at the header row's start (the Feed's View chip). */
  readonly leading?: React.ReactNode;
  /** Drawn at the header row's end; a track is balanced by an empty slot at the start. */
  readonly trailing?: React.ReactNode;
  /** Drawn along the header's bottom edge, full width, over its last points:
   *  never part of the measured header height (the Feed's scoring progress). */
  readonly headerEdge?: React.ReactNode;
  /** A one-page tab (Stories, Settings): the heading drawn in place of a track. */
  readonly title?: string;
  /** Segmented tabs: the track spans the header (Library). */
  readonly fullWidth?: boolean;
  readonly testID?: string;
}
