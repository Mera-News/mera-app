import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { noticeLook } from '@/components/custom/toast/notice-tone';
import { FACTS_ENDED, RESTORE_ENDED_FACTS } from '@/lib/database/services/fact-expiry';
import { APP_UPDATED, useOpenUpdateNotes } from '@/lib/ota-notice';
import { usePlanAi } from '@/lib/subscription/use-mera-ai';
import { useSetupOn } from '@/lib/setup/setup-store';
import { useColors } from '@/lib/theme/tokens';
import { BottomSheetScrollView } from '@/components/ui/bottom-sheet';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View, useWindowDimensions } from 'react-native';
import NotificationSheet from './NotificationSheet';
import { relativeTime } from './NotificationRow';
import NOTE_TRANSLATIONS from './ota-notes.json';
import { parseJson, resolveText, runNotificationAction, useNotificationSheet } from './notification-actions';

const NOTES = noticeLook(APP_UPDATED);
const ENDED = noticeLook(FACTS_ENDED);

// The feature list of WHATS_NEW_RELEASE (lib/ota-notice), most useful first. `paid`: only for a plan with Mera AI.
const FEATURES = [
    { id: 'town' },
    { id: 'sides' },
    { id: 'preferredFirst' },
    { id: 'storyFilter' },
    { id: 'coverage' },
    { id: 'tripStart', paid: true },
    { id: 'moveTab' },
    { id: 'exportHistory' },
] as const;

// Made when the update was prepared (scripts/ota-notes-translate.js). Keyed by the English note with
// whitespace collapsed, then by app language. English and older notes have no entry.
const bundledNote = (message: string, language: string): string | undefined =>
    (NOTE_TRANSLATIONS as Record<string, Record<string, string>>)[message.replace(/\s+/g, ' ').trim()]?.[language];

/**
 * The notification sheets, mounted ONCE in the logged-in layout so they open
 * wherever the reader is: What's new opens from an App updated row (dated release notes) and by itself
 * once per feature release (WhatsNewHost, the feature list); A fact ended opens from a facts_ended row.
 * Renders nothing while both are closed.
 */
export default function NotificationSheetHost() {
    const { t, i18n } = useTranslation();
    const c = useColors();
    const { height } = useWindowDimensions();
    const notes = useOpenUpdateNotes();
    const { notesAt, factsEnded, factsEndedOpen } = useNotificationSheet();
    const paid = usePlanAi() === 'on';
    const endedParams = parseJson<Record<string, unknown>>(factsEnded?.contextJson ?? null) ?? undefined;
    // Nothing opens over setup.
    if (useSetupOn()) return null;

    return (
        <>
            <NotificationSheet
                testID="update-notes"
                open={notes.open}
                onClose={() => useOpenUpdateNotes.setState({ open: false })}
                onClosed={() => useNotificationSheet.setState({ notesAt: null })}
                tone={NOTES.tone}
                icon={NOTES.icon}
                scrolls
                title={t('notificationCenter.update.notesTitle')}
                // The feature list carries no date.
                age={notes.notes ? relativeTime(t, notesAt ?? new Date()) : undefined}
                actions={[{ label: t('common.done'), onPress: () => {}, testID: 'update-notes-done' }]}
            >
                {!notes.notes ? (
                    // The sheet does not scroll for you.
                    <BottomSheetScrollView style={{ maxHeight: height * 0.5 }} contentContainerStyle={{ gap: 12 }}>
                        {FEATURES.filter((f) => paid || !('paid' in f)).map((f, i, all) => (
                            <View
                                key={f.id}
                                testID={`whats-new-${f.id}`}
                                style={{
                                    paddingBottom: i < all.length - 1 ? 12 : 0,
                                    borderBottomWidth: i < all.length - 1 ? 1 : 0,
                                    borderBottomColor: c.line,
                                }}
                            >
                                <Text style={{ color: c.ink, fontSize: 16, lineHeight: 24 }}>
                                    {t(`notificationCenter.whatsNew.${f.id}`)}
                                </Text>
                            </View>
                        ))}
                    </BottomSheetScrollView>
                ) : notes.notes.length === 0 ? (
                    <Text style={{ color: c.ink, fontSize: 16, lineHeight: 24 }}>{t('notificationCenter.update.notesEmpty')}</Text>
                ) : (
                    // Up to 10 notes. A note scrolled into view asks for its translation on the list's tick.
                    <BottomSheetScrollView style={{ maxHeight: height * 0.5 }} contentContainerStyle={{ gap: 16 }}>
                        {notes.notes.map((note, i, all) => {
                            const translated = bundledNote(note.message, i18n.language);
                            const style = { color: c.ink, fontSize: 16, lineHeight: 24 };
                            return (
                                <View
                                    key={note.at}
                                    style={{
                                        gap: 4,
                                        paddingBottom: i < all.length - 1 ? 16 : 0,
                                        borderBottomWidth: i < all.length - 1 ? 1 : 0,
                                        borderBottomColor: c.line,
                                    }}
                                >
                                    <Text style={{ color: c.ink3, fontSize: 13, lineHeight: 18 }}>
                                        {new Date(note.at).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' })}
                                    </Text>
                                    {/* Release notes are free text: never through t(). */}
                                    {translated ? (
                                        <Text style={style}>{translated}</Text>
                                    ) : (
                                        <TranslatableDynamic text={note.message} textLanguage="en" style={style} />
                                    )}
                                </View>
                            );
                        })}
                    </BottomSheetScrollView>
                )}
            </NotificationSheet>
            <NotificationSheet
                testID="facts-ended"
                open={factsEndedOpen}
                onClose={() => useNotificationSheet.setState({ factsEndedOpen: false })}
                onClosed={() => useNotificationSheet.setState({ factsEnded: null })}
                tone={ENDED.tone}
                icon={ENDED.icon}
                title={resolveText(factsEnded?.title ?? 'notifications.factsEndedTitle', endedParams)}
                age={factsEnded ? relativeTime(t, factsEnded.createdAt) : undefined}
                body={resolveText(factsEnded?.body ?? 'notifications.factsEndedBody', endedParams)}
                actions={[
                    {
                        label: t('notifications.factsEndedUndo'),
                        primary: true,
                        testID: 'facts-ended-undo',
                        onPress: () => {
                            if (factsEnded) void runNotificationAction(factsEnded, { id: RESTORE_ENDED_FACTS });
                        },
                    },
                    { label: t('notificationCenter.update.notNow'), onPress: () => {}, testID: 'facts-ended-not-now' },
                ]}
            />
        </>
    );
}
