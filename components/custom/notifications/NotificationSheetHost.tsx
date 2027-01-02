import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';
import { beginSetupAgain } from '@/components/custom/setup/begin-setup-again';
import { noticeLook } from '@/components/custom/toast/notice-tone';
import { FACTS_ENDED, RESTORE_ENDED_FACTS } from '@/lib/database/services/fact-expiry';
import { APP_UPDATED, useOpenUpdateNotes } from '@/lib/ota-notice';
import { askFreshStart, markFreshStartSeen } from '@/lib/subscription/fresh-start';
import { useMeraAi, usePlanAi } from '@/lib/subscription/use-mera-ai';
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

// The feature list of WHATS_NEW_RELEASE (lib/ota-notice), most useful first. `paid`: only on a plan with Mera AI on.
const FEATURES = [
    { id: 'openSource' },
    { id: 'names' },
    { id: 'searchScript' },
    { id: 'feedSort', paid: true },
    { id: 'factSort', paid: true },
    { id: 'storyLanguage' },
    { id: 'siteData' },
] as const;

// Made when the update was prepared (scripts/ota-notes-translate.js). Keyed by the English note with
// whitespace collapsed, then by app language. English and older notes have no entry.
const bundledNote = (message: string, language: string): string | undefined =>
    (NOTE_TRANSLATIONS as Record<string, Record<string, string>>)[message.replace(/\s+/g, ' ').trim()]?.[language];

const closeNotes = () => useOpenUpdateNotes.setState({ open: false });

// Either button, the scrim, Back or a swipe. The PIN lock is none of these, so the card comes back after it.
const closeTour = () => {
    closeNotes();
    void markFreshStartSeen();
};

async function takeTour(): Promise<void> {
    // Setup could not start: the card comes back at the next launch.
    if (!(await beginSetupAgain().catch(() => false))) await askFreshStart(false);
}

/**
 * The notification sheets, mounted ONCE in the logged-in layout so they open
 * wherever the reader is: What's new opens from an App updated row (dated release notes) and by itself
 * once per feature release (WhatsNewHost, the feature list); the offer to take the setup tour again
 * opens in its place (`freshStart`); A fact ended opens from a facts_ended row.
 * Renders nothing while all are closed.
 */
export default function NotificationSheetHost() {
    const { t, i18n } = useTranslation();
    const c = useColors();
    const { height } = useWindowDimensions();
    const notes = useOpenUpdateNotes();
    const { notesAt, factsEnded, factsEndedOpen } = useNotificationSheet();
    const plan = usePlanAi();
    const meraAi = useMeraAi();
    const paid = plan === 'on' && meraAi === 'on';
    const tour = notes.freshStart;
    const words = { color: c.ink2, fontSize: 16, lineHeight: 24 };
    const endedParams = parseJson<Record<string, unknown>>(factsEnded?.contextJson ?? null) ?? undefined;
    // Nothing opens over setup.
    if (useSetupOn()) return null;

    return (
        <>
            <NotificationSheet
                testID="update-notes"
                open={notes.open && !tour}
                onClose={closeNotes}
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
                testID="setup-again"
                open={notes.open && !!tour}
                onClose={closeTour}
                // Its words scroll; uncapped, the title and two buttons would leave them no room.
                maxScale={SHEET_MAX_SCALE}
                tone={NOTES.tone}
                icon={NOTES.icon}
                scrolls
                title={t('notificationCenter.setupAgain.title')}
                actions={[
                    {
                        label: t('notificationCenter.setupAgain.yes'),
                        primary: true,
                        testID: 'setup-again-yes',
                        onPress: () => void takeTour(),
                    },
                    { label: t('notificationCenter.setupAgain.no'), testID: 'setup-again-no', onPress: () => {} },
                ]}
            >
                <BottomSheetScrollView style={{ maxHeight: height * 0.4 }} contentContainerStyle={{ gap: 12 }}>
                    {tour?.until ? (
                        <Text style={words}>
                            {t('notificationCenter.setupAgain.gift', {
                                date: new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'long' }).format(
                                    new Date(tour.until),
                                ),
                            })}
                        </Text>
                    ) : null}
                    {tour?.until && tour.off ? <Text style={words}>{t('notificationCenter.setupAgain.off')}</Text> : null}
                    <Text style={words}>{t('notificationCenter.setupAgain.body')}</Text>
                </BottomSheetScrollView>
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
