import DataMeterCard from '@/components/custom/config-mera/DataMeterCard';
import WhatMeraKeepsCard from '@/components/custom/config-mera/WhatMeraKeepsCard';
import DrillDownHeader, { SUBPAGE_TOP_GAP } from '@/components/custom/config-panel/DrillDownHeader';
import { useColors } from '@/lib/theme/tokens';
import { Group, GroupLabel, Help, Row } from '@/components/custom/you/rows';
import { Spinner } from '@/components/ui/spinner';
import { isBackupConfigured } from '@/lib/backup/key-store';
import database from '@/lib/database';
import { deleteAllFacts } from '@/lib/database/services/fact-service';
import * as coldstartTimeline from '@/lib/diagnostics/coldstart-timeline';
import { showDialog } from '@/lib/dialog';
import { toastManager } from '@/lib/toast-manager';
import { Q } from '@nozbe/watermelondb';
import { router, useFocusEffect, type Href } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';
import logger from '@/lib/logger';
import { clearFeedCacheAndResync } from './clear-feed-cache';
import { clearReadingHistory } from './clear-reading-history';
import { useExportHistory } from './use-export-history';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { setConfirmTopicDelete, shouldConfirmTopicDelete } from '@/components/custom/facts/topic-delete-confirm';
import { Switch } from '@/components/ui/switch';

// Facts, their topics and the places they gave go through `deleteAllFacts`. The feed
// cache is built from those topics, so it goes too, with any queued topic-gen
// jobs, or stale rows outlive what made them.
const DERIVED_FROM_FACTS_TABLES = ['article_suggestions', 'article_suggestion_facts', 'inference_jobs'];

interface ManageDataScreenProps {
    onBack?: () => void;
}

/**
 * Settings > Your data (FinalSettings #15): Backup as one row to its own
 * screen, then what Mera keeps (the card, What's on this phone and Export reading
 * history), then Delete (Clear profile, Clear feed cache, Clear reading history). Delete account
 * sits above Log out in Settings (`use-delete-account.tsx`). No "Clear article
 * cache" (it clears itself) and no "Wipe all" (owner Y10).
 */
const ManageDataScreen: React.FC<ManageDataScreenProps> = ({ onBack }) => {
    const insets = useSafeAreaInsets();
    const colors = useColors();
    // Ends above the tab bar and the Mera button (lib/navigation/tab-bar.ts LIST_END_RESERVE).
    const endClearance = useListEndClearance();
    const { t } = useTranslation();
    const [isProcessing, setIsProcessing] = useState(false);
    const [clearingFeed, setClearingFeed] = useState(false);
    const { exporting, exportHistory } = useExportHistory('ManageDataScreen');

    // The Backup screen's own rule (provider, confirmed code, key), re-read on
    // focus so a change made there shows on return. Null until read: no value.
    const [backupOn, setBackupOn] = useState<boolean | null>(null);
    useFocusEffect(
        useCallback(() => {
            void isBackupConfigured().then(setBackupOn, () => setBackupOn(false));
        }, []),
    );
    // Ask before deleting a topic: on until the delete dialog's "Don't ask
    // again"; re-read on focus so that choice shows here.
    const [askTopicDelete, setAskTopicDelete] = useState(true);
    useFocusEffect(
        useCallback(() => {
            void shouldConfirmTopicDelete().then(setAskTopicDelete);
        }, []),
    );
    const toggleAskTopicDelete = useCallback((on: boolean) => {
        setAskTopicDelete(on);
        void setConfirmTopicDelete(on);
    }, []);

    const deleteTables = useCallback(async (tableNames: string[]) => {
        await database.write(async () => {
            const batches = await Promise.all(
                tableNames.map(async (table) => {
                    const records = await database.get(table).query(Q.where('id', Q.notEq(''))).fetch();
                    return records.map((r) => r.prepareDestroyPermanently());
                }),
            );
            await database.batch(batches.flat());
        });
    }, []);

    const clear = useCallback(
        async (kind: 'factsTopics' | 'viewingHistory') => {
            if (isProcessing || clearingFeed) return;
            const ok = await showDialog({
                title: kind === 'factsTopics' ? t('manageData.clearProfileTitle') : t('manageData.clearHistoryTitle'),
                body: kind === 'factsTopics' ? t('manageData.factsModalDescription') : t('manageData.viewingHistoryModalDescription'),
                confirmLabel: t('common.delete'),
                cancelLabel: t('common.cancel'),
                destructive: true,
            });
            if (!ok) return;
            setIsProcessing(true);
            try {
                if (kind === 'factsTopics') {
                    // Re-anchor the DEV cold-start timeline: this clear is the new t0.
                    coldstartTimeline.arm('cache-clear:factsTopics');
                    await deleteAllFacts();
                    await deleteTables(DERIVED_FROM_FACTS_TABLES);
                    await clearFeedCacheAndResync();
                } else {
                    await clearReadingHistory();
                }
                toastManager.showSuccess(t('manageData.deletedTitle'), t('manageData.deletedDescription'));
            } catch {
                toastManager.showError(t('manageData.errorTitle'), t('manageData.errorDescription'));
            } finally {
                setIsProcessing(false);
            }
        },
        [deleteTables, t, isProcessing, clearingFeed],
    );

    // Its own busy flag, so the Clear profile spinner does not light this row.
    const clearFeedCache = useCallback(async () => {
        if (clearingFeed || isProcessing) return;
        const ok = await showDialog({
            title: t('manageData.clearFeedCacheTitle'),
            body: t('manageData.clearFeedCacheBody'),
            confirmLabel: t('common.delete'),
            cancelLabel: t('common.cancel'),
            destructive: true,
        });
        if (!ok) return;
        setClearingFeed(true);
        try {
            coldstartTimeline.arm('cache-clear:feed');
            await clearFeedCacheAndResync();
            toastManager.showSuccess(t('manageData.feedCacheClearedTitle'), t('manageData.feedCacheClearedBody'));
        } catch (err) {
            logger.captureException(err, { tags: { component: 'ManageDataScreen', method: 'clearFeedCache' } });
            toastManager.showError(t('manageData.errorTitle'), t('manageData.errorDescription'));
        } finally {
            setClearingFeed(false);
        }
    }, [t, clearingFeed, isProcessing]);

    return (
        <View style={{ flex: 1, backgroundColor: colors.base }}>
            <View style={{ paddingTop: insets.top }}>
                <DrillDownHeader title={t('you.settings.yourData')} onBack={onBack} />
            </View>
            <View style={{ flex: 1 }}>
            <ScrollView
                contentContainerStyle={{ paddingHorizontal: 14, paddingTop: SUBPAGE_TOP_GAP, paddingBottom: endClearance }}
            >
                <Help>{t('manageData.intro')}</Help>
                <View style={{ height: 12 }} />
                <DataMeterCard />
                <Group>
                    <Row
                        testID="manage-data-backup"
                        leadingIcon="cloud-upload"
                        title={t('backup.title')}
                        subtitle={t('manageData.backupHint')}
                        value={backupOn === null ? undefined : backupOn ? t('you.settings.on') : t('you.settings.off')}
                        onPress={() => router.push('/logged-in/app_container/you/backup' as Href)}
                    />
                </Group>

                <GroupLabel>{t('manageData.lookAndTake')}</GroupLabel>
                <WhatMeraKeepsCard />
                <Group>
                    <Row
                        testID="manage-data-on-phone"
                        leadingIcon="storage"
                        title={t('observability.title')}
                        subtitle={t('manageData.onPhoneHint')}
                        onPress={() => router.push('/logged-in/preferences/observability' as Href)}
                    />
                    <Row
                        testID="manage-data-export-history"
                        leadingIcon="ios-share"
                        title={t('manageData.exportHistoryTitle')}
                        subtitle={t('manageData.exportHint')}
                        trailing={exporting ? <Spinner size="small" /> : null}
                        onPress={() => void exportHistory()}
                    />
                </Group>

                <GroupLabel>{t('manageData.deleteGroup')}</GroupLabel>
                <Group>
                    <Row
                        testID="manage-data-clear-profile"
                        leadingIcon="psychology"
                        title={t('manageData.clearProfileTitle')}
                        subtitle={t('manageData.clearProfileHint')}
                        trailing={isProcessing ? <Spinner size="small" /> : null}
                        disabled={clearingFeed || isProcessing}
                        onPress={() => void clear('factsTopics')}
                    />
                    <Row
                        testID="manage-data-clear-feed-cache"
                        leadingIcon="delete-sweep"
                        title={t('manageData.clearFeedCacheTitle')}
                        subtitle={t('manageData.clearFeedCacheHint')}
                        trailing={clearingFeed ? <Spinner size="small" /> : null}
                        disabled={clearingFeed || isProcessing}
                        onPress={() => void clearFeedCache()}
                    />
                    <Row
                        testID="manage-data-clear-history"
                        leadingIcon="history"
                        title={t('manageData.clearHistoryTitle')}
                        subtitle={t('manageData.clearHistoryHint')}
                        onPress={() => void clear('viewingHistory')}
                    />
                    <Row
                        testID="manage-data-ask-topic-delete"
                        leadingIcon="help-outline"
                        title={t('manageData.askBeforeTopicDelete')}
                        subtitle={t('manageData.askBeforeTopicDeleteHint')}
                        trailing={<Switch value={askTopicDelete} onToggle={toggleAskTopicDelete} size="md" />}
                        hideChevron
                    />
                </Group>
            </ScrollView>
            </View>
        </View>
    );
};

export default ManageDataScreen;
