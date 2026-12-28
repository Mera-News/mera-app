import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { noticeLook } from '@/components/custom/toast/notice-tone';
import { FACTS_ENDED, RESTORE_ENDED_FACTS } from '@/lib/database/services/fact-expiry';
import { APP_UPDATED, RESTART_FOR_UPDATE, UPDATE_AVAILABLE, useOpenUpdateNotes } from '@/lib/ota-notice';
import { useSetupOn } from '@/lib/setup/setup-store';
import { useColors } from '@/lib/theme/tokens';
import { notifyScrollTick } from '@/lib/visibility-tick';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, Text, View, useWindowDimensions } from 'react-native';
import NotificationSheet from './NotificationSheet';
import { relativeTime } from './NotificationRow';
import NOTE_TRANSLATIONS from './ota-notes.json';
import { parseJson, resolveText, runNotificationAction, useNotificationSheet } from './notification-actions';

const NOTES = noticeLook(APP_UPDATED);
const UPDATE = noticeLook(UPDATE_AVAILABLE);
const ENDED = noticeLook(FACTS_ENDED);

// Made when the update was prepared (scripts/ota-notes-translate.js). Keyed by the English note with
// whitespace collapsed, then by app language. English and older notes have no entry.
const bundledNote = (message: string, language: string): string | undefined =>
    (NOTE_TRANSLATIONS as Record<string, Record<string, string>>)[message.replace(/\s+/g, ' ').trim()]?.[language];

/**
 * The notification sheets, mounted ONCE in the logged-in layout so they open
 * wherever the reader is: What's new opens from an App updated row AND from the
 * "Mera updated" toast's See what's new (which fires after a reload, usually
 * far from the inbox); Update ready opens from an update_available row, and
 * A fact ended from a facts_ended row.
 * Renders nothing while both are closed.
 */
export default function NotificationSheetHost() {
    const { t, i18n } = useTranslation();
    const c = useColors();
    const { height } = useWindowDimensions();
    const notes = useOpenUpdateNotes();
    const { updateReady, updateReadyOpen, notesAt, factsEnded, factsEndedOpen } = useNotificationSheet();
    const params = parseJson<Record<string, unknown>>(updateReady?.contextJson ?? null) ?? undefined;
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
                title={t('notificationCenter.update.notesTitle')}
                // From the toast it has just happened.
                age={relativeTime(t, notesAt ?? new Date())}
                actions={[{ label: t('common.done'), onPress: () => {}, testID: 'update-notes-done' }]}
            >
                {notes.notes.length === 0 ? (
                    <Text style={{ color: c.ink, fontSize: 16, lineHeight: 24 }}>{t('notificationCenter.update.notesEmpty')}</Text>
                ) : (
                    // Up to 10 notes: the sheet does not scroll for you.
                    // A note scrolled into view asks for its translation on a tick.
                    <ScrollView
                        style={{ maxHeight: height * 0.5 }}
                        contentContainerStyle={{ gap: 16 }}
                        onScroll={notifyScrollTick}
                        onContentSizeChange={notifyScrollTick}
                        scrollEventThrottle={16}
                    >
                        {notes.notes.map((note, i) => {
                            const translated = bundledNote(note.message, i18n.language);
                            const style = { color: c.ink, fontSize: 16, lineHeight: 24 };
                            return (
                                <View
                                    key={note.at}
                                    style={{
                                        gap: 4,
                                        paddingBottom: i < notes.notes.length - 1 ? 16 : 0,
                                        borderBottomWidth: i < notes.notes.length - 1 ? 1 : 0,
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
                    </ScrollView>
                )}
            </NotificationSheet>
            <NotificationSheet
                testID="update-ready"
                open={updateReadyOpen}
                onClose={() => useNotificationSheet.setState({ updateReadyOpen: false })}
                onClosed={() => useNotificationSheet.setState({ updateReady: null })}
                tone={UPDATE.tone}
                icon={UPDATE.icon}
                title={resolveText(updateReady?.title ?? 'notificationCenter.update.availableTitle', params)}
                age={updateReady ? relativeTime(t, updateReady.createdAt) : undefined}
                body={resolveText(updateReady?.body ?? 'notificationCenter.update.availableBody', params)}
                actions={[
                    {
                        label: t('notificationCenter.update.restart'),
                        primary: true,
                        testID: 'update-ready-restart',
                        onPress: () => {
                            if (updateReady) void runNotificationAction(updateReady, { id: RESTART_FOR_UPDATE });
                        },
                    },
                    { label: t('notificationCenter.update.notNow'), onPress: () => {}, testID: 'update-ready-not-now' },
                ]}
            />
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
