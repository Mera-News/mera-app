import DrillDownHeader, { SUBPAGE_TOP_GAP } from '@/components/custom/config-panel/DrillDownHeader';
import { OriginalToggle, OriginalViewContext, useOriginalView, usePublicationNames } from '@/components/custom/original-view/OriginalView';
import { Group, GroupLabel } from '@/components/custom/you/rows';
import { Appear } from '@/components/ui/appear';
import { Pressable } from '@/components/ui/pressable';
import { Spinner } from '@/components/ui/spinner';
import { Text } from '@/components/ui/text';
import type PersonaChangeLogModel from '@/lib/database/models/PersonaChangeLog';
import { getChangeTargets, observeRecent, revertChange, type ChangeTarget } from '@/lib/database/services/persona-change-log-service';
import { ACTION_NAMES } from '@/lib/news-harness/persona-management/action-names';
import { showDialog } from '@/lib/dialog';
import { hapticLight } from '@/lib/haptics';
import logger from '@/lib/logger';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';
import { formatTimeAgo } from '@/lib/algorithms/time-ago';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, View } from 'react-native';
import { isRevertible, sourceLabelKey, undoNeedsTarget } from './action-display';
import { changeSummary, type ChangeContext } from './change-summary';
import { useListEndClearance } from '@/lib/navigation/tab-bar';

interface PersonaAuditScreenProps {
    readonly onBack: () => void;
}

interface Day {
    readonly label: string;
    readonly rows: PersonaChangeLogModel[];
}

/** The row's `targetId`, or '' when it has none or its JSON is unreadable. */
function targetIdOf(row: PersonaChangeLogModel): string {
    try {
        const id = (JSON.parse(row.actionJson) as { targetId?: unknown }).targetId;
        return typeof id === 'string' ? id : '';
    } catch {
        return '';
    }
}

/** Day headers: Today, then the date in the app language. */
function dayLabel(date: Date, today: string, language: string | undefined): string {
    const now = new Date();
    if (date.toDateString() === now.toDateString()) return today;
    try {
        return date.toLocaleDateString(language, { day: 'numeric', month: 'long' });
    } catch {
        return date.toLocaleDateString();
    }
}

/**
 * Changes to your profile (FinalProfile #16): every change in plain words,
 * by day, each with its source and age, and Undo where it can be undone
 * (behind a confirm). Not every change can be: deleting a fact or a place
 * has no inverse (`isRevertible`), and neither has a
 * change to something since deleted (`undoNeedsTarget`).
 */
const PersonaAuditScreen: React.FC<PersonaAuditScreenProps> = ({ onBack }) => {
    const endClearance = useListEndClearance();
    const { t, i18n } = useTranslation();
    const colors = useColors();
    const [rows, setRows] = useState<PersonaChangeLogModel[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [revertingId, setRevertingId] = useState<string | null>(null);
    const [targets, setTargets] = useState<ReadonlyMap<string, ChangeTarget>>(new Map());
    const view = useOriginalView();
    // Publication rows key by name, so they read in the app language (or as published).
    const publicationNames = useMemo(
        () => rows.flatMap((r) => (r.actionType === ACTION_NAMES.SET_PUBLICATION_PREF && targetIdOf(r) ? [targetIdOf(r)] : [])),
        [rows],
    );
    const publicationNameOf = usePublicationNames(publicationNames, view);

    // Reactive newest-first log. revertChange flips `reverted` and appends a
    // `revert_change` row, both of which arrive through this same subscription.
    useEffect(() => {
        const sub = observeRecent(100).subscribe((next) => {
            setRows(next);
            setIsLoading(false);
        });
        return () => sub.unsubscribe();
    }, []);

    // What the rows' target ids name (topics, facts, filters, places), re-read
    // whenever the list changes. Publication rows key by name instead.
    useEffect(() => {
        let live = true;
        const ids: string[] = [];
        for (const row of rows) {
            // A row with no readable target renders as its action label.
            const id = targetIdOf(row);
            if (!id || row.actionType === ACTION_NAMES.SET_PUBLICATION_PREF) continue;
            ids.push(id);
        }
        getChangeTargets(ids)
            .then((next) => live && setTargets(next))
            .catch((error) => logger.captureException(error, { tags: { component: 'PersonaAuditScreen', method: 'getChangeTargets' } }));
        return () => {
            live = false;
        };
    }, [rows]);

    const ctx: ChangeContext = useMemo(
        () => ({
            targets,
            publication: publicationNameOf,
            rowsById: new Map(rows.map((r) => [r.id, r])),
        }),
        [targets, publicationNameOf, rows],
    );

    const days: Day[] = useMemo(() => {
        const out: Day[] = [];
        for (const row of rows) {
            const label = dayLabel(row.createdAt, t('common.today'), i18n?.language);
            const last = out[out.length - 1];
            if (last && last.label === label) last.rows.push(row);
            else out.push({ label, rows: [row] });
        }
        return out;
    }, [rows, t, i18n?.language]);

    const undo = useCallback(
        async (row: PersonaChangeLogModel) => {
            const ok = await showDialog({
                title: t('personaAudit.revertConfirmTitle'),
                body: `${t('personaAudit.revertConfirmBody')}\n\n${changeSummary(t, row, ctx)}`,
                confirmLabel: t('personaAudit.revertConfirmCta'),
                cancelLabel: t('common.cancel'),
            });
            if (!ok) return;
            setRevertingId(row.id);
            void hapticLight();
            try {
                // The target may have been deleted since the row was drawn: same toast, nothing to report.
                const id = targetIdOf(row);
                if (undoNeedsTarget(row.actionType) && !(await getChangeTargets([id])).has(id)) {
                    setTargets((prev) => new Map([...prev].filter(([key]) => key !== id)));
                    toastManager.showError(t('personaAudit.revertFailedTitle'), t('personaAudit.revertFailedBody'));
                    return;
                }
                await revertChange(row.id);
                toastManager.showSuccess(t('personaAudit.revertSuccessTitle'), t('personaAudit.revertSuccessBody'));
            } catch (error) {
                // revertChange throws for action types with no inverse yet, or if
                // the target row is gone. The list is unchanged (reactive).
                logger.captureException(error, {
                    tags: { component: 'PersonaAuditScreen', method: 'revertChange' },
                    extra: { changeLogId: row.id, actionType: row.actionType },
                });
                toastManager.showError(t('personaAudit.revertFailedTitle'), t('personaAudit.revertFailedBody'));
            } finally {
                setRevertingId(null);
            }
        },
        [t, ctx],
    );

    const renderRow = (row: PersonaChangeLogModel) => {
        const reverted = row.reverted;
        // A deleted target stays listed, with nothing to undo.
        const canUndo =
            !reverted && isRevertible(row.actionType) && (!undoNeedsTarget(row.actionType) || targets.has(targetIdOf(row)));
        const source = t(`personaAudit.sources.${sourceLabelKey(row.source)}` as never);
        const meta = [source, reverted ? t('personaAudit.revertedBadge') : null, formatTimeAgo(t, row.createdAt.getTime())]
            .filter(Boolean)
            .join(' · ');
        return (
            <View
                key={row.id}
                testID={`persona-audit-row-${row.id}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 16 }}
            >
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text
                        size="md"
                        style={{ color: reverted ? colors.ink3 : colors.ink, textDecorationLine: reverted ? 'line-through' : 'none' }}
                        numberOfLines={3}
                    >
                        {changeSummary(t, row, ctx)}
                    </Text>
                    <Text style={{ color: colors.ink2, fontSize: 13 }}>{meta}</Text>
                </View>
                {canUndo ? (
                    revertingId === row.id ? (
                        <Spinner size="small" />
                    ) : (
                        <Pressable
                            testID={`persona-audit-revert-${row.id}`}
                            onPress={() => undo(row)}
                            accessibilityRole="button"
                            accessibilityLabel={t('articleMenu.undo')}
                            style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
                        >
                            <Text style={{ color: colors.accentText, fontSize: 15, fontWeight: '600' }}>{t('articleMenu.undo')}</Text>
                        </Pressable>
                    )
                ) : null}
            </View>
        );
    };

    const renderDay = ({ item }: { item: Day }) => (
        <View style={{ marginHorizontal: 14 }}>
            <GroupLabel>{item.label}</GroupLabel>
            <Group>{item.rows.map(renderRow)}</Group>
        </View>
    );

    return (
        <OriginalViewContext.Provider value={view}>
        <View style={{ flex: 1 }}>
            <DrillDownHeader title={t('personaAudit.title')} onBack={onBack} rightAction={<OriginalToggle />} />
            {isLoading ? (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                    <Spinner size="large" />
                </View>
            ) : rows.length === 0 ? (
                <Text style={{ color: colors.ink2, fontSize: 14, lineHeight: 20, marginHorizontal: 18, marginTop: SUBPAGE_TOP_GAP }}>
                    {t('personaAudit.empty')}
                </Text>
            ) : (
                <Appear style={{ flex: 1 }}>
                <FlatList
                    data={days}
                    keyExtractor={(day) => day.label}
                    renderItem={renderDay}
                    contentContainerStyle={{ paddingBottom: endClearance }}
                    showsVerticalScrollIndicator={false}
                />
                </Appear>
            )}
        </View>
        </OriginalViewContext.Provider>
    );
};

export default PersonaAuditScreen;
