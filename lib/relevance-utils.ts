// BAND-LADDER UNIFICATION (relevance v3, 2026-08-05): the thresholds below used
// to be a private, hardcoded copy of the band cutoffs (0.53/0.77), independent
// of `bucketOf` (feed-select/ownership.ts, 0.4/0.6/0.8 — Dashboard section
// viability) and of `relevanceBandRank` (lib/feed-ordering/priority-order.ts,
// its own hardcoded 0.53/0.77 copy). An article at 0.53-0.60 was MEDIUM here
// but LOW for Dashboard sections — a real, user-visible misclassification.
// `bandOf`/`bandRank` (feed-select/ownership.ts) are now the ONE source of
// truth for all three; this file reads cutoffs from `bandOf` instead of
// re-hardcoding them, so the worded chip can never again disagree with feed
// ordering, or a Dashboard section about a story's band.
import { bandOf } from '@/lib/news-harness/feed-select/ownership';

export const getRelevanceLabel = (relevance: number): string => {
    switch (bandOf(relevance)) {
        case 'EMERGENCY': return 'Emergency Priority Articles';
        case 'HIGH': return 'High Priority Articles';
        case 'MEDIUM': return 'Medium Priority Articles';
        case 'LOW': return 'Low Priority Articles';
        default: return 'Irrelevant Articles'; // SUB_GATE (incl. negative sentinels)
    }
};

/** The level pill's word, as an i18n key ("High", "Med", "Low"...). Colour is
 *  the pill's own (RelevanceChip), from the theme tokens. */
export type RelevanceLabelKey =
    | 'relevance.unprocessed'
    | 'relevance.emergency'
    | 'relevance.high'
    | 'relevance.medium'
    | 'relevance.low'
    | 'relevance.irrelevant';

export const relevanceLabelKey = (relevance: number): RelevanceLabelKey => {
    // Negative sentinel ("not yet processed") is this file's own concept, not a
    // relevance band: checked before `bandOf`, which only knows actual scores.
    if (relevance < 0) return 'relevance.unprocessed';
    switch (bandOf(relevance)) {
        case 'EMERGENCY': return 'relevance.emergency';
        case 'HIGH': return 'relevance.high';
        case 'MEDIUM': return 'relevance.medium';
        case 'LOW': return 'relevance.low';
        default: return 'relevance.irrelevant'; // SUB_GATE
    }
};
