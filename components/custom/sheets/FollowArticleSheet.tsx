// ••• > Follow this story (owner): "I want to follow" with the article itself in the blank's place, as a
// compact card nobody can edit, and Mera's versions of its story under "Pick the one you mean." as
// onboarding's plain rows; one tap follows. The article seeds the story, as the chat's follow did. With no
// answer from Mera (offline, no model, a refusal) the one row is the headline itself. Above the rows a resting
// blank, "Something else?", opens the free-text Follow a story step instead (owner). Once followed: the
// story's news (SheetFollowed), and Cancel unfollows it and brings the rows back.
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import type { FeedbackSubject } from '@/components/custom/cards/feedback-subject';
import { ArticleCompactCardBase } from '@/components/custom/cards/ArticleCompactCardBase';
import { useContinue } from '@/components/custom/onboarding/flow/continue';
import { countryEnglish } from '@/components/custom/onboarding/flow/country-name';
import { completeFollow, unfollowOnboardingStory, useOnboardingSuggest, useStoredFollows } from '@/components/custom/onboarding/flow/deps';
import BlankSentence, { splitSentence } from '@/components/custom/onboarding/parts/BlankSentence';
import PickList, { type PickRowItem } from '@/components/custom/onboarding/parts/PickList';
import { getSuggestionByArticleId } from '@/lib/database/services/article-suggestion-reads';
import logger from '@/lib/logger';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';
import { trackStoryWithProposal } from '@/lib/tracking/track-actions';

import SheetAlreadyFollowing from './SheetAlreadyFollowing';
import SheetFollowed from './SheetFollowed';

type Row = { image: string | null; titleOriginal?: string };

export default function FollowArticleSheet({
    subject,
    country,
    onDone,
    onSomethingElse,
}: {
    subject: FeedbackSubject;
    /** The reader's home country (alpha-2): Mera's versions name its angle. */
    country: string | null;
    onDone: () => void;
    /** "Something else?": the reader wants a story of their own words instead. */
    onSomethingElse: () => void;
}) {
    const { t } = useTranslation();
    const colors = useColors();
    const appLanguage = useAppLanguage();
    const { before, after } = splitSentence(t('onboarding.v2.follow.sentence'));
    const [row, setRow] = useState<Row | null>(null);
    // `created`: this sheet made the follow (not an 'already'), so it may offer "Keep articles for".
    const [followed, setFollowed] = useState<{ label: string; search: string; created: boolean } | null>(null);
    const [saving, setSaving] = useState(false);
    // Cancel and Done wait for the story's news to come back (owner).
    const [fetched, setFetched] = useState(false);

    useEffect(() => {
        let live = true;
        getSuggestionByArticleId(subject.articleId)
            .then((r) => live && r && setRow({ image: r.image_url ?? null, titleOriginal: r.title_original ?? undefined }))
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [subject.articleId]);

    // Read once: a pick here must not change the question under the answer.
    const stored = useStoredFollows();
    const [picked] = useState(() => stored.map((s) => s.search ?? s.label));
    const input = useMemo(
        () => (country ? { typed: subject.title, headline: true as const, country: { code: country, name: countryEnglish(country) }, picked } : null),
        [country, subject.title, picked],
    );
    const answer = useOnboardingSuggest(completeFollow, input, { debounceMs: 0 });
    const settled = input === null || answer.skipped || answer.data !== null;
    const meraRows = (answer.data ?? []).filter((r) => !r.own);
    const options = settled ? (meraRows.length ? meraRows : [{ label: subject.title, search: subject.title }]) : [];

    const follow = async (label: string, search: string) => {
        if (saving) return;
        setSaving(true);
        try {
            const result = await trackStoryWithProposal(subject, { label, searchText: search, labelLanguage: appLanguage });
            if (result === 'skipped') throw new Error('follow skipped');
            setFollowed({ label, search, created: result === 'followed' });
        } catch (error) {
            logger.warn('[sheets] article follow not saved', { error: String(error) });
            toastManager.showError(t('onboarding.v2.follow.saveFailed'), '');
        } finally {
            setSaving(false);
        }
    };
    // Cancel: one step back, so the follow just made goes too (a story followed before stays).
    const cancel = async () => {
        if (!followed) return;
        if (followed.created) await unfollowOnboardingStory(followed.search).catch((error: unknown) =>
            logger.warn('[sheets] cancelled article follow not removed', { error: String(error) }),
        );
        setFetched(false);
        setFollowed(null);
    };
    useContinue(
        followed && (fetched || !followed.created)
            ? { enabled: true, onPress: onDone, onCancel: () => void cancel(), keepForSearch: followed.created ? followed.search : undefined }
            : null,
    );

    if (followed && !followed.created) {
        return <SheetAlreadyFollowing search={followed.search} subject={subject} testID="sheet-follow-article-already" />;
    }
    if (followed) {
        return <SheetFollowed label={followed.label} search={followed.search} testID="sheet-follow-article-followed" onFetched={setFetched} />;
    }

    const rows: PickRowItem[] = options.map((o, i) => ({
        key: `${i}:${o.search}`,
        label: o.label,
        fromMera: meraRows.length > 0,
        onPress: () => void follow(o.label, o.search),
        testID: `sheet-follow-article-pick-${i}`,
    }));
    return (
        <View style={styles.root} testID="sheet-follow-article">
            {before ? <Text style={[styles.sentence, { color: colors.ink }]}>{before}</Text> : null}
            <View pointerEvents="none" testID="sheet-follow-article-card">
                <ArticleCompactCardBase
                    articleId={subject.articleId}
                    imageUrl={row?.image}
                    titleEnglish={subject.title}
                    titleOriginal={row?.titleOriginal}
                    sourceLanguage={subject.languageCode ?? undefined}
                    pubDate={subject.pubDate}
                    languageCode={subject.languageCode}
                    countryCode={subject.countryCode}
                    publicationName={subject.publicationName}
                />
            </View>
            {after ? <Text style={[styles.sentence, { color: colors.ink }]}>{after}</Text> : null}
            {/* A resting blank, never focused here: a tap opens the free-text step, which focuses its own. */}
            <Pressable
                onPress={onSomethingElse}
                accessibilityRole="button"
                accessibilityLabel={t('sheets.somethingElse')}
                testID="sheet-follow-article-something-else"
            >
                <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    <BlankSentence
                        template="{blank}"
                        value=""
                        onChangeText={() => undefined}
                        fieldLabel={t('sheets.somethingElse')}
                        hint={t('sheets.somethingElse')}
                        editable={false}
                    />
                </View>
            </Pressable>
            <PickList line={t('onboarding.v2.follow.pickOne')} rows={rows} loading={!settled || saving} testID="sheet-follow-article-picks" />
        </View>
    );
}

const styles = StyleSheet.create({
    root: { gap: 18 },
    // Onboarding's question size (BlankSentence).
    sentence: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
});
