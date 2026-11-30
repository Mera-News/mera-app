// Tidy-up suggestions as cards at the top of Feed > Notifications (owner: one
// card per suggestion, Accept and Dismiss on the card; the Tidy up screen and
// its Profile row are gone). Each card says what the suggestion is and what
// accepting does; nothing changes until the reader chooses. A duplicate offers
// Merge (behind a confirm: it deletes the second fact for good) or Keep both.
// A follow_instead offer is the same card with its own words, and it also sits
// in the Feed's empty state, because that reader never reaches this page.
import { sentenceCase } from '@/components/custom/facts/sentence-case';
import { PAGE_SIDE_INSET } from '@/components/custom/nav/page-registry';
import { useHubFacts } from '@/components/custom/you/use-hub-data';
import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import {
    acceptProposal,
    followInsteadTakesFact,
    getPendingProposals,
    rejectProposal,
    subscribeHygieneChange,
} from '@/lib/database/services/hygiene-service';
import { showDialog } from '@/lib/dialog';
import { hapticLight } from '@/lib/haptics';
import { showCloudOnlyNotice } from '@/lib/llm/cloud-only-notice';
import logger from '@/lib/logger';
import {
    isNoStakeOffer,
    type HygieneProposal,
    type HygieneProposalKind,
} from '@/lib/news-harness/persona-management/fact-hygiene';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';
import type { TFunction } from 'i18next';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

/** What each kind of suggestion is, in a title (FinalProfile #14). */
function titleForKind(kind: HygieneProposalKind, t: TFunction): string {
    switch (kind) {
        case 'duplicate_facts':
            return t('hygiene.titleDuplicate');
        case 'too_broad_fact':
            return t('hygiene.titleTooBroad');
        case 'stale_topic':
            return t('hygiene.titleStaleTopic');
        case 'stale_fact':
            return t('hygiene.titleStaleFact');
        case 'location_conflict':
            return t('hygiene.titleLocationConflict');
        case 'follow_instead':
            return t('hygiene.titleFollowInstead');
        default:
            return t('hygiene.titleIncoherentTopics');
    }
}

/** The one-line "what happens if you accept" preview per kind. */
function effectPreview(kind: HygieneProposalKind, t: TFunction): string {
    switch (kind) {
        case 'duplicate_facts':
            // C2: the second fact is deleted; no topics move and there is no undo.
            return t('hygiene.mergeNote');
        case 'too_broad_fact':
            return t('hygiene.effectTooBroad');
        case 'stale_topic':
            return t('hygiene.effectStaleTopic');
        case 'stale_fact':
            return t('hygiene.effectStaleFact');
        case 'incoherent_topics':
            return t('hygiene.effectIncoherentTopics');
        case 'location_conflict':
            return t('hygiene.effectLocationConflict');
        case 'follow_instead':
            return t('hygiene.effectFollowInstead');
        default:
            return '';
    }
}

/**
 * The suggestion in one line, naming its facts or topics. Null for a proposal
 * saved before `subject` existed: the title and effect line still say what it is.
 */
function summaryFor(item: HygieneProposal, t: TFunction): string | null {
    const subject = item.subject as HygieneProposal['subject'] | undefined;
    if (!subject) return null;
    const [fact = '', other = ''] = subject.facts;
    switch (item.kind) {
        case 'duplicate_facts':
            return t('hygiene.summary.duplicate', { fact, other });
        case 'location_conflict':
            return t('hygiene.summary.locationConflict', { fact, other });
        case 'stale_fact':
            return t('hygiene.summary.staleFact', { fact });
        case 'too_broad_fact':
            return t('hygiene.summary.tooBroad', { fact });
        case 'stale_topic':
            return t('hygiene.summary.staleTopicNoFeed', {
                topic: subject.topics[0] ?? '',
                count: subject.idleWeeks ?? 0,
                fact,
            });
        case 'incoherent_topics':
            return t('hygiene.summary.incoherentTopics', {
                count: subject.topics.length,
                fact,
                topics: subject.topics.join(', '),
            });
        case 'follow_instead':
            return t(isNoStakeOffer(item) ? 'hygiene.summary.followInsteadNoStake' : 'hygiene.summary.followInsteadFlood', {
                topic: subject.topics[0] ?? '',
            });
        default:
            return null;
    }
}

const ActionButton: React.FC<{
    readonly label: string;
    readonly onPress: () => void;
    readonly filled?: boolean;
    readonly disabled: boolean;
    readonly testID: string;
}> = ({ label, onPress, filled = false, disabled, testID }) => {
    const colors = useColors();
    return (
        <Pressable
            testID={testID}
            onPress={onPress}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled }}
            // Disabled is neutral grey, never a dimmed accent (components/ui/button).
            style={{
                minWidth: 88,
                paddingHorizontal: 16,
                height: 44,
                borderRadius: 999,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: disabled ? colors.surface : filled ? colors.accent : 'transparent',
                borderWidth: filled && !disabled ? 0 : 1,
                borderColor: colors.line,
            }}
        >
            <Text style={{ color: disabled ? colors.ink3 : filled ? colors.onAccent : colors.ink, fontSize: 15, fontWeight: '600' }}>
                {label}
            </Text>
        </Pressable>
    );
};

/** The confirm before a follow_instead accept. A lost read says the fact goes,
 *  the claim that cannot surprise anyone. */
async function confirmFollowInstead(proposal: HygieneProposal, t: TFunction): Promise<boolean> {
    const takesFact = await followInsteadTakesFact(proposal).catch(() => true);
    const topic = proposal.subject.topics[0] ?? '';
    return showDialog({
        title: t('hygiene.titleFollowInstead'),
        body: takesFact
            ? t('hygiene.followInsteadFactGoes', { fact: proposal.subject.facts[0] ?? '', topic })
            : t('hygiene.followInsteadTopicMoves', { topic }),
        confirmLabel: t('trackedStories.follow'),
        cancelLabel: t('common.cancel'),
        destructive: takesFact,
    });
}

/** The pending suggestions, live, with Accept and Dismiss. */
export function useHygieneSuggestions() {
    const { t } = useTranslation();
    const [items, setItems] = useState<HygieneProposal[]>([]);
    const [actingId, setActingId] = useState<string | null>(null);

    const load = useCallback(async () => {
        try {
            setItems(await getPendingProposals());
        } catch (error) {
            logger.captureException(error, { tags: { component: 'HygieneSuggestionCard', method: 'load' } });
        }
    }, []);

    useEffect(() => {
        void load();
        return subscribeHygieneChange(() => void load());
    }, [load]);

    const accept = useCallback(
        async (proposal: HygieneProposal) => {
            if (actingId) return;
            if (proposal.kind === 'duplicate_facts') {
                const ok = await showDialog({
                    title: t('hygiene.titleDuplicate'),
                    body: t('hygiene.mergeNote'),
                    confirmLabel: t('hygiene.merge'),
                    cancelLabel: t('common.cancel'),
                    destructive: true,
                });
                if (!ok) return;
            }
            if (proposal.kind === 'follow_instead' && !(await confirmFollowInstead(proposal, t))) return;
            setActingId(proposal.id);
            void hapticLight();
            // Optimistic: drop the card immediately.
            setItems((prev) => prev.filter((p) => p.id !== proposal.id));
            try {
                const res = await acceptProposal(proposal.id);
                if (res.needsCloud) {
                    // On-device: nothing ran, the proposal stays. Say why, once.
                    void showCloudOnlyNotice();
                    void load();
                } else if (res.floorHeld) {
                    // Nothing was cleaned and nothing failed: the proposal is settled, quietly.
                } else if (res.applied && res.ok && proposal.kind === 'follow_instead') {
                    toastManager.showSuccess(
                        t('hygiene.followInsteadDoneTitle', { topic: proposal.subject.topics[0] ?? '' }),
                        t('hygiene.followInsteadDoneBody'),
                    );
                } else if (res.applied && res.ok) {
                    toastManager.showSuccess(t('hygiene.appliedTitle'), t('hygiene.appliedBody'));
                } else {
                    toastManager.showError(t('hygiene.applyFailedTitle'), t('hygiene.applyFailedBody'));
                    void load(); // restore truth from storage
                }
            } catch (error) {
                logger.captureException(error, {
                    tags: { component: 'HygieneSuggestionCard', method: 'accept', kind: proposal.kind },
                });
                void load();
            } finally {
                setActingId(null);
            }
        },
        [actingId, t, load],
    );

    const dismiss = useCallback(
        async (proposal: HygieneProposal) => {
            if (actingId) return;
            setActingId(proposal.id);
            void hapticLight();
            setItems((prev) => prev.filter((p) => p.id !== proposal.id));
            try {
                await rejectProposal(proposal.id);
            } catch (error) {
                logger.captureException(error, {
                    tags: { component: 'HygieneSuggestionCard', method: 'reject', kind: proposal.kind },
                });
                void load();
            } finally {
                setActingId(null);
            }
        },
        [actingId, load],
    );

    return { items, actingId, accept, dismiss };
}

export const HygieneSuggestionCard: React.FC<{
    readonly item: HygieneProposal;
    readonly busy: boolean;
    readonly onAccept: (item: HygieneProposal) => void;
    readonly onDismiss: (item: HygieneProposal) => void;
    /** False inside a list that already keeps the page's side inset. */
    readonly inset?: boolean;
}> = ({ item, busy, onAccept, onDismiss, inset = true }) => {
    const { t } = useTranslation();
    const colors = useColors();
    const duplicate = item.kind === 'duplicate_facts';
    const follow = item.kind === 'follow_instead';
    const facts = useHubFacts();
    // A proposal saved before `subject` existed has no summary: name its facts
    // from the table instead, so Accept is never blind.
    const factNames = (facts ?? [])
        .filter((f) => item.targetFactIds.includes(f.id))
        .map((f) => sentenceCase(f.statement))
        .join('\n');
    const summary = summaryFor(item, t) ?? (factNames || null);
    return (
        <View
            testID={`hygiene-card-${item.id}`}
            style={{
                marginHorizontal: inset ? PAGE_SIDE_INSET : 0,
                marginBottom: 12,
                paddingVertical: 14,
                paddingHorizontal: 16,
                gap: 8,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: colors.line,
            }}
        >
            <Text style={{ color: colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '600' }}>{titleForKind(item.kind, t)}</Text>
            {summary ? (
                <Text style={{ color: colors.ink2, fontSize: 14, lineHeight: 20 }} numberOfLines={4}>
                    {summary}
                </Text>
            ) : null}
            <Text style={{ color: colors.ink3, fontSize: 14, lineHeight: 20 }}>{effectPreview(item.kind, t)}</Text>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
                <ActionButton
                    testID={`hygiene-accept-${item.id}`}
                    label={duplicate ? t('hygiene.merge') : follow ? t('trackedStories.follow') : t('hygiene.accept')}
                    onPress={() => onAccept(item)}
                    filled
                    disabled={busy}
                />
                <ActionButton
                    testID={`hygiene-reject-${item.id}`}
                    label={duplicate ? t('hygiene.keepBoth') : follow ? t('hygiene.keepFact') : t('hygiene.reject')}
                    onPress={() => onDismiss(item)}
                    disabled={busy}
                />
            </View>
        </View>
    );
};

/** The waiting follow_instead offer, or nothing: what the Feed's empty state shows. */
export const PendingFollowOffer: React.FC = () => {
    const { items, actingId, accept, dismiss } = useHygieneSuggestions();
    const offer = items.find((p) => p.kind === 'follow_instead');
    if (!offer) return null;
    return (
        <HygieneSuggestionCard
            item={offer}
            busy={actingId === offer.id}
            onAccept={accept}
            onDismiss={dismiss}
            inset={false}
        />
    );
};
