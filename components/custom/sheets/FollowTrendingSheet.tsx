// A Trending now row on the Stories tab (owner): the story is followed and its news shown with Cancel and
// Done. The preview needs a followed story to exist, so this follows on mount and Cancel unfollows it, but
// only a follow this sheet made: an 'already' answer (a race) is never deleted. Only Done keeps the story:
// the scrim, Back and a swipe are Cancel too (dismissAppSheet), also while the save still runs, when the
// late follow is undone as it lands. The first of Done and Cancel wins. Neither shows until the news
// has come back (owner); the moving tray fills the wait, and a swipe still cancels.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import StateGlyph from '@/components/custom/state-glyph/StateGlyph';
import { useContinue } from '@/components/custom/onboarding/flow/continue';
import { followOnboardingStory, unfollowOnboardingStory } from '@/components/custom/onboarding/flow/deps';
import logger from '@/lib/logger';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

import SheetAlreadyFollowing from './SheetAlreadyFollowing';
import SheetFollowed from './SheetFollowed';
import { closeAppSheet, closeAppSheetThen, setAppSheetDismiss } from './sheet-store';

/** `search` is the text the story is followed by; a Trending this year row's is English. */
export default function FollowTrendingSheet({ label, search }: { label: string; search: string }) {
    const { t } = useTranslation();
    const colors = useColors();
    const [state, setState] = useState<'saving' | 'followed' | 'already'>('saving');
    const [fetched, setFetched] = useState(false);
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
        followOnboardingStory({ label, searchText: search })
            .catch((error: unknown) => {
                logger.warn('[sheets] trending follow not saved', { error: String(error) });
                return 'skipped' as const;
            })
            .then((result) => {
                if (settled.current === 'cancel') {
                    if (result === 'followed') void unfollowOnboardingStory(search).catch(() => false);
                    return;
                }
                if (!live.current) return;
                if (result === 'skipped') {
                    closeAppSheetThen(() => toastManager.showError(t('onboarding.v2.follow.saveFailed'), ''));
                    return;
                }
                created.current = result === 'followed';
                setState(result);
            });
    }, [label, search, t]);

    const cancel = useCallback(() => {
        if (settled.current) return;
        settled.current = 'cancel';
        // Still saving (the save's own answer undoes it) or an 'already': nothing of ours to delete.
        if (!created.current) return closeAppSheet();
        const gone = new Promise<void>((resolve) => closeAppSheetThen(resolve));
        void Promise.all([unfollowOnboardingStory(search).catch(() => false), gone]).then(([ok]) => {
            if (!ok) toastManager.showError(t('errors.somethingWentWrong'), t('trackedStories.deleteFailed'));
        });
    }, [search, t]);
    const done = () => {
        if (settled.current) return;
        settled.current = 'done';
        closeAppSheet();
    };

    useEffect(() => {
        setAppSheetDismiss(cancel);
        return () => setAppSheetDismiss(null);
    }, [cancel]);
    useContinue(
        state === 'already' || (state === 'followed' && fetched)
            ? { enabled: true, onPress: done, onCancel: cancel, cancelCloses: true, keepForSearch: state === 'followed' ? search : undefined }
            : null,
    );

    // SheetFollowed looks the story up once on mount, so it mounts only once the follow exists.
    if (state === 'saving') {
        return (
            <View style={styles.saving} accessible accessibilityRole="progressbar" accessibilityLabel={t('onboarding.v2.news.fetching')} testID="sheet-follow-trending-saving">
                <StateGlyph kind="tray" size={56} color={colors.ink2} moving />
                <Text style={[styles.stage, { color: colors.ink2 }]}>{t('onboarding.v2.news.fetching')}</Text>
            </View>
        );
    }
    // Already followed: no news here, the reader is pointed to the story that has it.
    if (state === 'already') return <SheetAlreadyFollowing search={search} testID="sheet-follow-trending-already" />;
    return <SheetFollowed label={label} search={search} testID="sheet-follow-trending-followed" onFetched={setFetched} />;
}

const styles = StyleSheet.create({
    saving: { paddingVertical: 48, alignItems: 'center', gap: 12 },
    stage: { fontSize: 15, lineHeight: 22, fontWeight: '600' },
});
