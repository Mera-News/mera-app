import {
    isStarInherited,
    publisherPrefNames,
    resolvePrefLevel,
    type PrefRowLike,
} from '@/lib/algorithms/publication-pref-level';
import { revertSourcePrefChange, setSourcePrefFromUi } from '@/lib/database/services/publication-pref-ui-actions';
import { observeActive } from '@/lib/database/services/publication-preference-service';
import { fetchPublicationPrefNames, knownSourceNamesForPublisher } from '@/lib/database/services/publisher-source-names';
import { observeActive as observeSubscriptions } from '@/lib/database/services/user-publication-subscription-service';
import logger from '@/lib/logger';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { toastManager } from '@/lib/toast-manager';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { localizedCountryName } from './country-search';
import { followPublication, isFollowed, unfollowPublication } from './follow-publication';
import { setNotPreferredWithUndo } from './set-not-preferred';

export interface RowPublisher {
    readonly publisherId: string;
    readonly rawName: string;
    /** Alpha-3; decides whether the star comes from a preferred country. */
    readonly countryCode?: string | null;
    /** The full source set, when the list has it. A search hit does not. */
    readonly sourceNames?: readonly string[];
}

/** A stored country row, such as one chat wrote. */
export interface StoredCountry {
    readonly alpha2: string;
    readonly alpha3: string;
    /** The English name the scope row stores. */
    readonly label: string;
}

/**
 * A follow draft (the Explore setup sheet: nothing saves before Done). `isFollowed` answers for a
 * publication the draft changed (undefined: the stored state shows); `toggle` gets the row and
 * whether its star is lit now, and writes nothing.
 */
export interface FollowDraft {
    readonly isFollowed: (publisherId: string) => boolean | undefined;
    readonly toggle: (pub: RowPublisher, starredNow: boolean) => void;
}

/**
 * Star and Not preferred for a list of rows, on ONE observation of the
 * preference rows (a row per publication would be one per list item). Spread
 * `publisherRow` or `storedCountryRow` onto a `SourceRow` (or the country page's
 * `PublicationControlRow`), and mount one `InheritedStarHelp` with `helpCountry` beside the list.
 * `undoUnstar`: a list whose rows leave when unstarred (You > Sources) offers Undo, as Not preferred does.
 * The star is FOLLOWED (owner): Preferred or Subscribed (Subscribed implies Preferred). A star writes
 * through `followPublication`; an unstar through `unfollowPublication`, which also cancels the
 * subscription (Undo restores both). With a `draft` the star only toggles the draft.
 */
export function usePublicationRowPrefs({ undoUnstar = false, draft }: { undoUnstar?: boolean; draft?: FollowDraft } = {}) {
    const { t } = useTranslation();
    const appLanguage = useAppLanguage();
    const [rows, setRows] = useState<readonly PrefRowLike[]>([]);
    const [subscribed, setSubscribed] = useState<ReadonlySet<string>>(new Set());
    const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
    const [helpCountry, setHelpCountry] = useState<string | null>(null);
    // A second tap can land before the busy render.
    const running = useRef(new Set<string>());

    useEffect(() => {
        const sub = observeActive().subscribe((next) => setRows(next));
        const subscriptions = observeSubscriptions().subscribe((next) =>
            setSubscribed(new Set(next.map((s) => s.publisherId))),
        );
        return () => {
            sub.unsubscribe();
            subscriptions.unsubscribe();
        };
    }, []);

    const run = useCallback(
        async (key: string, write: () => Promise<boolean>) => {
            if (running.current.has(key)) return;
            running.current.add(key);
            setBusy(new Set(running.current));
            try {
                if (!(await write())) toastManager.showInfo(t('you.sources.saveError'));
            } catch (error) {
                logger.captureException(error, { tags: { component: 'usePublicationRowPrefs', method: 'write' } });
                toastManager.showInfo(t('you.sources.saveError'));
            } finally {
                running.current.delete(key);
                setBusy(new Set(running.current));
            }
        },
        [t],
    );

    const publisherRow = (p: RowPublisher) => {
        const names = publisherPrefNames(p.sourceNames ?? [], knownSourceNamesForPublisher(p.publisherId) ?? [], p.rawName);
        const level = resolvePrefLevel(rows, names);
        const isSubscribed = subscribed.has(p.publisherId);
        // A subscription is the publication's own tag: nothing is inherited over it.
        const inherited = !isSubscribed && isStarInherited(rows, names, p.countryCode);
        const country = inherited && p.countryCode ? localizedCountryName(p.countryCode, appLanguage) : null;
        // Fetched before each write, never from the row: a search hit's names are
        // only those that matched, and a preference under part of them reaches
        // part of the publication's news. A throw refuses the write.
        const allNames = async () => {
            try {
                return await fetchPublicationPrefNames({
                    publisherId: p.publisherId,
                    publisherName: p.rawName,
                    sourceNames: p.sourceNames,
                });
            } catch {
                return null;
            }
        };
        const stored = isFollowed(level, isSubscribed);
        const starred = draft?.isFollowed(p.publisherId) ?? stored;
        return {
            starred,
            subscribed: isSubscribed,
            // In Explore a country's star does not follow its publications, so it shows nothing there.
            inheritedFrom: draft ? null : country,
            notPreferred: level === 'muted',
            busy: busy.has(p.publisherId),
            onStar: (shownAs: string) => {
                // The draft first: in Explore a publication from a preferred country is its own chip.
                if (draft) {
                    draft.toggle(p, starred);
                    return;
                }
                if (country) {
                    setHelpCountry(country);
                    return;
                }
                const pub = { publisherId: p.publisherId, rawName: p.rawName, countryCode: p.countryCode, sourceNames: p.sourceNames };
                void run(p.publisherId, async () => {
                    try {
                        if (!stored) return (await followPublication(pub)).applied;
                        const res = await unfollowPublication(pub);
                        if (res.applied && undoUnstar) {
                            toastManager.showUndoToast({
                                title: t('personaAudit.summary.cleared', { name: shownAs }),
                                undoLabel: t('articleMenu.undo'),
                                undoTestID: 'publication-unstar-undo',
                                undoneTitle: t('feedbackTree.undoneTitle'),
                                onUndo: res.undo,
                            });
                        }
                        return res.applied;
                    } catch {
                        // The names could not be had: the write is refused.
                        return false;
                    }
                });
            },
            onNotPreferred: (shownAs: string) => {
                void run(p.publisherId, async () => {
                    const all = await allNames();
                    if (!all) return false;
                    if (level !== 'muted') return setNotPreferredWithUndo(all, shownAs, t);
                    return (await setSourcePrefFromUi({ kind: 'publisher', names: all }, 'none')).applied;
                });
            },
        };
    };

    // A country is never offered as a preference. A row chat or an older build
    // stored still ranks its publications, so a reader must be able to take it off.
    const storedCountryRow = (c: StoredCountry) => {
        const key = `country:${c.alpha3}`;
        const target = { kind: 'country' as const, countryAlpha2: c.alpha2, label: c.label };
        return {
            busy: busy.has(key),
            onRemove: (shownAs: string) => {
                void run(key, async () => {
                    const res = await setSourcePrefFromUi(target, 'none');
                    if (res.applied) {
                        toastManager.showUndoToast({
                            title: t('you.sources.countryCleared', { country: shownAs }),
                            undoLabel: t('articleMenu.undo'),
                            undoTestID: 'country-clear-undo',
                            undoneTitle: t('feedbackTree.undoneTitle'),
                            onUndo: () => revertSourcePrefChange(res),
                        });
                    }
                    return res.applied;
                });
            },
        };
    };

    const closeHelp = useCallback(() => setHelpCountry(null), []);
    return { publisherRow, storedCountryRow, helpCountry, closeHelp };
}
