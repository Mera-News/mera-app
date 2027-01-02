// Setup's "What should Mera know?" in the app's fact sheet. A saved fact closes the sheet, except the first:
// its topics show first, and the sheet draws this step's Continue.
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { sentenceCase } from '@/components/custom/facts/sentence-case';
import { useFactCards } from '@/components/custom/facts/use-fact-cards';
import ChatTopicsCard from '@/components/custom/floating-chat/ChatTopicsCard';
import { FactChoiceCard, type FactChoiceResolution } from '@/components/custom/floating-chat/FactChoiceCard';
import StateGlyph from '@/components/custom/state-glyph/StateGlyph';
import FactStarters, { useStarterStarts } from '@/components/custom/sheets/FactStarters';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { useHubFacts } from '@/components/custom/you/use-hub-data';
import { commitFactChoices } from '@/lib/chat-tools/fact-commit';
import { retryTopicGeneration } from '@/lib/chat-tools/tool-handlers';
import { getFacts } from '@/lib/database/services/fact-service';
import { holdFactOnScreen } from '@/lib/database/services/topic-planning-service';
import logger from '@/lib/logger';
import { isHomeEntry } from '@/lib/mera-harness/core/fact-normalise';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';
import { isCountryStepFact } from '@/lib/onboarding-data/progress';
import { isSetupOn, useSetupAgain } from '@/lib/setup/setup-store';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { inHomeQueue, readHomeTown, type HomeTown } from '@/lib/subscription/ensure-country-fact';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

import { countryInSentence } from '../flow/country-name';
import { factChoiceFor, useReadFacts } from '../flow/deps';
import { useOnboardingDirection } from '../flow/direction';
import type { StepProps } from '../flow/step-props';
import { factCommit, suggestionOf, useFactReadings, type FactReadings } from '../flow/use-fact-readings';
import { useContinue } from '../flow/continue';
import { useOnReconnect } from '../flow/use-on-reconnect';
import BlankSentence, { SHEET_MAX_SCALE } from '../parts/BlankSentence';
import DidYouMean from '../parts/DidYouMean';
import ProtocolBadge from '../parts/ProtocolBadge';
import { useThinkingDone } from '../parts/ThinkingMark';

/** The longest a handed-in sentence waits for Mera's reading. */
const READING_WAIT_MS = 6_000;
/** Continue comes even if the topics have not. */
const FINDING_WAIT_MS = 8_000;

type Saved = { id: string; skillId?: string };

/** A save and the home it would replace, both read at the save's turn. */
async function atTurn(r: FactReadings, statement: string, typed: string) {
    const before = await getFacts();
    const commit = factCommit(r, statement);
    const stored = before.map((f) => ({ id: f.id, statement: f.statement, attribute: f.questionnaireAttribute ?? null }));
    const homeId = commit.questionnaire ? factChoiceFor(statement, stored, { typed, skillId: commit.skillId }).replacesFactId : null;
    return { before, commit, home: before.find((f) => f.id === homeId) };
}

export default function SetupFacts({ counts, onDone }: Pick<StepProps, 'counts' | 'onDone'>) {
    // The fact records mutate in place: the compiler would cache what it drew the first time.
    'use no memo';
    const facts = useHubFacts();
    /** The reader's first fact, shown with its topics. */
    const [first, setFirst] = useState<Saved | null>(null);
    if (!first) {
        return <Ask country={counts.country} onSaved={(saved, wasFirst) => (wasFirst ? setFirst(saved) : onDone())} />;
    }
    const fact = facts?.find((f) => f.id === first.id);
    return fact ? <Topics fact={fact} skillId={first.skillId} onContinue={onDone} /> : null;
}

function Topics({ fact, skillId, onContinue }: { fact: Fact; skillId?: string; onContinue: () => void }) {
    'use no memo';
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const state = useFactCards(`setup:${fact.id}`, true)(fact);
    const finding = state.progress === 'finding';
    const failed = state.progress === 'failed' || (state.progress === 'offline' && !state.hasTopics);
    useEffect(() => holdFactOnScreen(fact.id), [fact.id]);

    // The mark stays at least 800 ms once it has shown.
    const [seen, setSeen] = useState(finding);
    if (finding && !seen) setSeen(true);
    const settled = useThinkingDone(seen, !finding);
    const mark = finding || (seen && !settled);
    const [findingMore, setFindingMore] = useState(false);
    // Once reached, Continue stays: a dropped connection or another run never takes it back.
    const [slow, setSlow] = useState(false);
    const busy = finding || findingMore;
    useEffect(() => {
        if (!busy) return undefined;
        const id = setTimeout(() => setSlow(true), FINDING_WAIT_MS);
        return () => clearTimeout(id);
    }, [busy]);
    // Registered even while it waits: that is what keeps setup's card off this page.
    useContinue({ enabled: slow || failed || !(mark || findingMore), onPress: onContinue });

    // The title stays the largest text at any size setting.
    const scale = { maxFontSizeMultiplier: SHEET_MAX_SCALE };
    const status = t(mark ? 'onboarding.v2.topics.thinking' : failed ? 'chatTopics.failed' : 'onboarding.v2.topics.line');
    useEffect(() => {
        AccessibilityInfo.announceForAccessibility(status);
    }, [status]);

    const retry = () => void retryTopicGeneration(fact.id, fact.statement, skillId);
    useOnReconnect(failed, retry);

    const heading = useRef<React.ComponentRef<typeof View>>(null);
    useEffect(() => {
        if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus');
    }, []);

    return (
        <View style={styles.topicsPage} testID="setup-facts-topics">
            <View ref={heading} accessible accessibilityRole="header">
                <TranslatableDynamic
                    {...scale}
                    text={sentenceCase(fact.statement)}
                    textLanguage="en"
                    style={{ ...styles.heading, color: colors.ink, ...dir.text }}
                    failedGlyph="decorative"
                />
            </View>
            {mark ? (
                <View
                    accessible
                    accessibilityRole="progressbar"
                    accessibilityLabel={t('onboarding.v2.topics.thinking')}
                    style={styles.thinking}
                    testID="onboarding-thinking"
                >
                    <StateGlyph kind="list" size={56} color={colors.ink2} moving />
                    <Text {...scale} style={[styles.line, styles.centred, { color: colors.ink2 }]}>{t('onboarding.v2.topics.thinking')}</Text>
                </View>
            ) : failed ? (
                <View style={styles.block}>
                    <Text {...scale} style={[styles.line, { color: colors.ink2 }, dir.text]}>{t('chatTopics.failed')}</Text>
                    <Pressable
                        onPress={retry}
                        accessibilityRole="button"
                        accessibilityLabel={t('trackedStories.tryAgain')}
                        style={[styles.retry, { borderColor: colors.line, alignSelf: dir.flip ? 'flex-end' : 'flex-start' }]}
                        testID="setup-facts-retry"
                    >
                        <Text {...scale} style={[styles.line, { color: colors.ink }]}>{t('trackedStories.tryAgain')}</Text>
                    </Pressable>
                </View>
            ) : (
                <View style={styles.block}>
                    <Text {...scale} style={[styles.faint, { color: colors.ink3 }, dir.text]}>{t('onboarding.v2.topics.line')}</Text>
                    <ChatTopicsCard
                        factId={fact.id}
                        factStatement={fact.statement}
                        topicSkillId={skillId}
                        onboarding
                        {...scale}
                        onFindingMoreChange={setFindingMore}
                    />
                </View>
            )}
        </View>
    );
}

function Ask({ country, onSaved }: { country: string | null; onSaved: (saved: Saved, wasFirst: boolean) => void }) {
    const colors = useColors();
    const { t } = useTranslation();
    const read = useReadFacts();
    const facts = read ?? [];
    const starts = useStarterStarts();
    const language = useAppLanguage();
    // A returning reader's home is never replaced unasked, not even the country's own.
    const again = useSetupAgain();
    const ownHome = (home: Parameters<typeof isCountryStepFact>[0], code: string | null) => !again && isCountryStepFact(home, code);
    const field = useRef<React.ComponentRef<typeof TextInput>>(null);
    const [words, setWords] = useState('');
    const text = words.trim();
    // A start on its own is no fact yet.
    const startOnly = !text || starts.includes(text);

    // The words the reader handed in: nothing of a reading shows before that.
    const [handed, setHanded] = useState<string | null>(null);
    const [lateFor, setLateFor] = useState<string | null>(null);
    const [box, setBox] = useState<{ readings: FactReadings; suggestion: string } | null>(null);
    // A home that would replace one the reader wrote: the fact card says what is lost.
    const [conflict, setConflict] = useState<{ readings: FactReadings; before: string[] } | null>(null);
    const saving = useRef(false);
    // The town question 1 was answered with names the "I live in" start.
    const [town, setTown] = useState<HomeTown | null>();
    useEffect(() => {
        void readHomeTown().then(setTown);
    }, []);
    const place = !country ? undefined : town && town.countryCode === country ? town.city : countryInSentence(country, language);
    const readings = useFactReadings({ text, asking: !startOnly, now: handed, country, facts });
    const waiting = handed !== null && handed === text && !box && !conflict;

    const takeAway = () => {
        setHanded(null);
        setLateFor(null);
        setBox(null);
        setConflict(null);
    };
    const failed = () => {
        toastManager.showError(t('onboarding.v2.facts.saveFailed'), '');
        takeAway();
    };

    const save = async (r: FactReadings, statement: string) => {
        if (saving.current) return;
        saving.current = true;
        try {
            const { wasFirst, commit, savedFacts } = await inHomeQueue(async () => {
                const { before, commit, home } = await atTurn(r, statement, text);
                // Only the home the reading named, or the country's own: nothing goes unasked. A returning
                // reader's replace is the fact card's alone.
                if (commit.questionnaire) {
                    commit.replaces = home && !again && (home.id === r.landing.replacesFactId || isCountryStepFact(home, country)) ? home.id : undefined;
                }
                return { wasFirst: before.length === 0, commit, ...(await commitFactChoices([commit])) };
            });
            const id = savedFacts[0]?.id;
            if (!id) throw new Error('not saved');
            onSaved({ id, skillId: commit.skillId }, wasFirst);
        } catch {
            logger.warn('[onboarding] fact not saved');
            failed();
        } finally {
            saving.current = false;
        }
    };

    const handIn = () => {
        if (startOnly || text.length < 2) return;
        Keyboard.dismiss();
        if (handed === text) return;
        setLateFor(null);
        setHanded(text);
    };
    useEffect(() => {
        if (!waiting) return undefined;
        const id = setTimeout(() => setLateFor(handed), READING_WAIT_MS);
        return () => clearTimeout(id);
    }, [waiting, handed]);
    useEffect(() => {
        if (!waiting || saving.current) return;
        const late = lateFor === handed;
        if (!read || (readings.loading && !late)) return;
        const replaced = facts.find((f) => f.id === readings.landing.replacesFactId);
        if (replaced && !readings.split && !ownHome({ statement: replaced.statement, questionnaireAttribute: replaced.attribute }, country)) {
            setConflict({ readings, before: facts.map((f) => f.id) });
            return;
        }
        const suggestion = suggestionOf(readings);
        if (suggestion === null) void save(readings, readings.saveAs);
        else setBox({ readings, suggestion });
    });

    // Pulled down while Mera reads: the words are saved as written, so the card still lands on Profile.
    const unread = useRef<{ readings: FactReadings; text: string; country: string | null; ownHome: typeof ownHome } | null>(null);
    useEffect(() => {
        // `ownHome` as it is now: setup may be over by the time the save has its turn.
        unread.current = waiting ? { readings, text, country, ownHome } : null;
    });
    useEffect(
        () => () => {
            const left = unread.current;
            // Setup ending (a wipe) also takes this page away: nothing is written then.
            if (!left || saving.current || !isSetupOn()) return;
            void inHomeQueue(async () => {
                const { commit, home } = await atTurn(left.readings, left.readings.saveAs, left.text);
                // Nobody can be asked any more: a home on file stays, and the words are an ordinary fact.
                if (home && !left.ownHome(home, left.country)) {
                    delete commit.questionnaire;
                    delete commit.replaces;
                }
                return commitFactChoices([commit]);
            }).catch(() => logger.warn('[onboarding] fact not saved'));
        },
        [],
    );

    const resolved = (r: FactChoiceResolution) => {
        if (r.outcome === 'failed') return failed();
        if (r.outcome === 'skipped' || !r.factId || !conflict) return takeAway();
        // A home was on file, so this is never the first fact.
        onSaved({ id: r.factId }, false);
    };

    // The question opening is said by moving to its field (no keyboard comes up).
    useEffect(() => {
        if (field.current) AccessibilityInfo.sendAccessibilityEvent(field.current, 'focus');
    }, []);

    return (
        <View style={styles.ask} testID="setup-facts">
            <BlankSentence
                template={t('onboarding.v2.facts.sentence')}
                value={words}
                onChangeText={(next) => {
                    takeAway();
                    setWords(next);
                }}
                fieldLabel={t('onboarding.v2.facts.field')}
                returnKeyType="done"
                onSubmitEditing={handIn}
                ready={!startOnly && text.length >= 2}
                inputRef={field}
                testID="setup-facts-field"
            />
            <FactStarters
                // Until the facts are read a home is unknown, and "I live in" would flash.
                hidden={!startOnly || !read}
                // With no answer to question 1 there is no "I live in" line.
                hasHome={!place || facts.some((f) => isHomeEntry({ statement: f.statement, questionnaire_attribute: f.attribute ?? '' }))}
                place={place}
                fieldLabel={t('onboarding.v2.facts.field')}
                onPick={(value, cursor) => {
                    takeAway();
                    setWords(value);
                    field.current?.focus();
                    // After the new value has reached the native field.
                    setTimeout(() => field.current?.setSelection?.(cursor, cursor), 0);
                }}
            />
            {startOnly ? <ProtocolBadge /> : null}
            {waiting ? (
                <View
                    accessible
                    accessibilityRole="progressbar"
                    accessibilityLabel={t('onboarding.v2.news.reading')}
                    style={styles.waiting}
                    testID="setup-facts-waiting"
                >
                    <StateGlyph kind="sheet" size={56} color={colors.ink2} moving />
                </View>
            ) : null}
            {box ? (
                <DidYouMean
                    key={box.suggestion}
                    suggestion={box.suggestion}
                    onKeep={() => void save(box.readings, box.readings.saveAs)}
                    onUse={() => void save(box.readings, box.suggestion)}
                />
            ) : null}
            {conflict ? (
                <FactChoiceCard
                    groupIndex={0}
                    options={conflict.readings.options}
                    optionRoles={conflict.readings.roles}
                    questionnaireAttribute={conflict.readings.landing.attribute}
                    replacesFactId={conflict.readings.landing.replacesFactId}
                    topicSkillId={conflict.readings.top?.skillId ?? null}
                    keepBothFirst={again}
                    onResolved={resolved}
                />
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    ask: { gap: 18 },
    topicsPage: { gap: 16 },
    // The question's size (BlankSentence).
    heading: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
    thinking: { alignItems: 'center', gap: 16, paddingVertical: 32 },
    line: { fontSize: 17, lineHeight: 24 },
    centred: { textAlign: 'center' },
    block: { gap: 12 },
    retry: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderRadius: 22 },
    faint: { fontSize: 14, lineHeight: 20 },
    waiting: { alignItems: 'center', paddingVertical: 24 },
});
