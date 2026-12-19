// A Trending now row on the Stories tab (owner): the story is followed and its news shown with Cancel and
// Done. The preview needs a followed story to exist, so this follows on mount and Cancel unfollows it, but
// only a follow this sheet made: an 'already' answer (a race) is never deleted.
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useContinue } from '@/components/custom/onboarding/flow/continue';
import { followOnboardingStory, unfollowOnboardingStory } from '@/components/custom/onboarding/flow/deps';
import logger from '@/lib/logger';
import { toastManager } from '@/lib/toast-manager';

import SheetFollowed from './SheetFollowed';
import { closeAppSheet } from './sheet-store';

export default function FollowTrendingSheet({ label }: { label: string }) {
    const { t } = useTranslation();
    const [state, setState] = useState<'saving' | 'followed'>('saving');
    const started = useRef(false);
    const created = useRef(false);
    const cancelling = useRef(false);

    useEffect(() => {
        if (started.current) return;
        started.current = true;
        followOnboardingStory({ label, searchText: label })
            .catch((error: unknown) => {
                logger.warn('[sheets] trending follow not saved', { error: String(error) });
                return 'skipped' as const;
            })
            .then((result) => {
                if (result === 'skipped') {
                    closeAppSheet();
                    toastManager.showError(t('onboarding.v2.follow.saveFailed'), '');
                    return;
                }
                created.current = result === 'followed';
                setState('followed');
            });
    }, [label, t]);

    const cancel = async () => {
        if (cancelling.current) return;
        cancelling.current = true;
        const ok = created.current ? await unfollowOnboardingStory(label).catch(() => false) : true;
        closeAppSheet();
        if (!ok) toastManager.showError(t('errors.somethingWentWrong'), t('trackedStories.deleteFailed'));
    };
    useContinue(state === 'followed' ? { enabled: true, onPress: closeAppSheet, onCancel: () => void cancel() } : null);

    return <SheetFollowed label={label} search={label} testID="sheet-follow-trending-followed" />;
}
