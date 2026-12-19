// A Trending now row on the Stories tab (owner): the story is followed and its news shown with Cancel and
// Done. The preview needs a followed story to exist, so this follows on mount and Cancel unfollows it, but
// only a follow this sheet made: an 'already' answer (a race) is never deleted. Only Done keeps the story:
// the scrim, Back and a swipe are Cancel too (dismissAppSheet), also while the save still runs, when the
// late follow is undone as it lands. The first of Done and Cancel wins.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useContinue } from '@/components/custom/onboarding/flow/continue';
import { followOnboardingStory, unfollowOnboardingStory } from '@/components/custom/onboarding/flow/deps';
import logger from '@/lib/logger';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

import SheetFollowed from './SheetFollowed';
import { closeAppSheet, closeAppSheetThen, setAppSheetDismiss } from './sheet-store';

export default function FollowTrendingSheet({ label }: { label: string }) {
    const { t } = useTranslation();
    const colors = useColors();
    const [state, setState] = useState<'saving' | 'followed'>('saving');
    const started = useRef(false);
    const created = useRef(false);
    const settled = useRef<'done' | 'cancel' | null>(null);
    const live = useRef(true);

    useEffect(() => {
        live.current = true;
        return () => {
            live.current = false;
        };
    }, []);

    useEffect(() => {
        if (started.current) return;
        started.current = true;
        followOnboardingStory({ label, searchText: label })
            .catch((error: unknown) => {
                logger.warn('[sheets] trending follow not saved', { error: String(error) });
                return 'skipped' as const;
            })
            .then((result) => {
                if (settled.current === 'cancel') {
                    if (result === 'followed') void unfollowOnboardingStory(label).catch(() => false);
                    return;
                }
                if (!live.current) return;
                if (result === 'skipped') {
                    closeAppSheetThen(() => toastManager.showError(t('onboarding.v2.follow.saveFailed'), ''));
                    return;
                }
                created.current = result === 'followed';
                setState('followed');
            });
    }, [label, t]);

    const cancel = useCallback(() => {
        if (settled.current) return;
        settled.current = 'cancel';
        // Still saving (the save's own answer undoes it) or an 'already': nothing of ours to delete.
        if (!created.current) return closeAppSheet();
        const gone = new Promise<void>((resolve) => closeAppSheetThen(resolve));
        void Promise.all([unfollowOnboardingStory(label).catch(() => false), gone]).then(([ok]) => {
            if (!ok) toastManager.showError(t('errors.somethingWentWrong'), t('trackedStories.deleteFailed'));
        });
    }, [label, t]);
    const done = () => {
        if (settled.current) return;
        settled.current = 'done';
        closeAppSheet();
    };

    useEffect(() => {
        setAppSheetDismiss(cancel);
        return () => setAppSheetDismiss(null);
    }, [cancel]);
    useContinue(state === 'followed' ? { enabled: true, onPress: done, onCancel: cancel, cancelCloses: true } : null);

    // SheetFollowed looks the story up once on mount, so it mounts only once the follow exists.
    if (state === 'saving') {
        return (
            <View style={styles.saving}>
                <ActivityIndicator color={colors.ink2} accessibilityLabel={t('common.saving')} accessibilityState={{ busy: true }} />
            </View>
        );
    }
    return <SheetFollowed label={label} search={label} testID="sheet-follow-trending-followed" />;
}

const styles = StyleSheet.create({ saving: { paddingVertical: 48, alignItems: 'center' } });
