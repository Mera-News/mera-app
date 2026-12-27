// Setup's facts page, one page for any number of facts:
//   HOME    "I live in ___", question 1's town or country first; a pick or Skip passes it.
//   TOPICS  one fact's topics, or Mera's mark while they are found. An older build's home comes unasked.
//   NEWS    that fact's news.
//   ASK     the cards so far above "About me:", and Continue on an empty field moves on.
// The open fact is one settings row (flow/setup-facts-row), so a relaunch reopens the same place.
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { confirmDeleteFact } from '@/components/custom/facts/delete-fact';
import FactCard from '@/components/custom/facts/FactCard';
import { sentenceCase } from '@/components/custom/facts/sentence-case';
import { useFactCards, type FactCardState } from '@/components/custom/facts/use-fact-cards';
import ChatTopicsCard from '@/components/custom/floating-chat/ChatTopicsCard';
import { FactChoiceCard, type FactChoiceResolution } from '@/components/custom/floating-chat/FactChoiceCard';
import MeraLogo from '@/components/custom/MeraLogo';
import FactStarters, { useStarterStarts } from '@/components/custom/sheets/FactStarters';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { orderFacts, useHubFacts } from '@/components/custom/you/use-hub-data';
import { appearIn } from '@/components/ui/appear/presets';
import { commitFactChoices } from '@/lib/chat-tools/fact-commit';
import { retryTopicGeneration } from '@/lib/chat-tools/tool-handlers';
import { deleteFact, getFacts } from '@/lib/database/services/fact-service';
import { holdFactOnScreen } from '@/lib/database/services/topic-planning-service';
import logger from '@/lib/logger';
import { isHomeEntry } from '@/lib/mera-harness/core/fact-normalise';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';
import { useMotionAllowed } from '@/lib/motion-gate';
import { CANONICAL_LOCATION_KEY } from '@/lib/mera-harness/core/combined-fact';
import { isCountryStepFact } from '@/lib/onboarding-data/progress';
import { ensureCountryFact, inHomeQueue, readHomeTown, type HomeTown } from '@/lib/subscription/ensure-country-fact';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';
import { notifyScrollTick } from '@/lib/visibility-tick';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import { countryInSentence } from '../flow/country-name';
import { factChoiceFor, useReadFacts } from '../flow/deps';
import { useOnboardingDirection } from '../flow/direction';
import { readSetupFacts, writeSetupFacts, type OpenFact, type SetupFactsRow } from '../flow/setup-facts-row';
import type { StepProps } from '../flow/step-props';
import { isTight } from '../flow/tight';
import { factCommit, suggestionOf, useFactReadings, type FactReadings } from '../flow/use-fact-readings';
import { useKeyboardHeight } from '../flow/use-keyboard-up';
import { useOnReconnect } from '../flow/use-on-reconnect';
import PlaceStep from './PlaceStep';
import BlankSentence, { SHEET_MAX_SCALE } from '../parts/BlankSentence';
import DidYouMean from '../parts/DidYouMean';
import FactNews from '../parts/FactNews';
import ProtocolBadge from '../parts/ProtocolBadge';
import { useThinkingDone } from '../parts/ThinkingMark';

/** The longest the page waits for the country's home to be written. */
const HOME_WAIT_MS = 5_000;
/** The longest a handed-in sentence waits for Mera's reading. */
const READING_WAIT_MS = 6_000;
/** Continue comes even if the topics have not. */
const FINDING_WAIT_MS = 8_000;
/** A fact just saved is a frame behind in the list; one still missing after this is gone. */
const GONE_AFTER_MS = 500;
/** Room for the floating Continue. */
const CONTINUE_CLEARANCE = 86;

const isHome = (f: Fact) =>
    isHomeEntry({ statement: f.statement, questionnaire_attribute: f.questionnaireAttribute ?? '' });

/** One write each way: the replaced home comes back in the same commit that removes the new fact. */
async function takeBack(id: string, home: OpenFact['home']) {
    try {
        if (!home) return await deleteFact(id);
        await inHomeQueue(() =>
            commitFactChoices([
                { statement: home.statement, questionnaire: { attribute: home.attribute ?? undefined }, skillId: 'topics/residence', replaces: id },
            ]),
        );
    } catch {
        logger.warn('[onboarding] fact not undone');
    }
}

async function openingRow(country: string | null): Promise<SetupFactsRow> {
    const saved = await readSetupFacts();
    let facts = await getFacts();
    if (saved.open) {
        const { id } = saved.open;
        return facts.some((f) => f.id === id) ? saved : { ...saved, open: null };
    }
    const ask = saved;
    if (saved.homeShown || facts.some((f) => !isHome(f))) return ask;
    if (!facts.length && country) {
        await Promise.race([
            ensureCountryFact().catch(() => logger.warn('[onboarding] home not written')),
            new Promise((resolve) => setTimeout(resolve, HOME_WAIT_MS)),
        ]);
        facts = await getFacts();
    }
    const home = orderFacts(facts).find(isHome);
    // No words: the home was not typed, so Back does not undo it.
    return home ? { homeShown: true, open: { id: home.id, stage: 'topics', created: false, words: '', home: null } } : ask;
}

export default function SetupFacts({ counts, onDone }: StepProps) {
    // The fact records mutate in place: the compiler would cache what it drew the first time.
    'use no memo';
    const { t } = useTranslation();
    const { height } = useWindowDimensions();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const keyboard = useKeyboardHeight();
    const motion = useMotionAllowed();
    const facts = useHubFacts();
    const [row, setRow] = useState<SetupFactsRow | null>(null);
    const [words, setWords] = useState('');
    // The reader's words outlast the page only once handed in or taken back.
    const keepDraft = (draft: string) =>
        setRow((current) => {
            if (!current || (current.draft ?? '') === draft) return current;
            const next = { ...current, draft: draft || undefined };
            void writeSetupFacts(next);
            return next;
        });
    // The fact whose news this visit just left, for Back from the question.
    const [lastShown, setLastShown] = useState<OpenFact | null>(null);
    const [undoing, setUndoing] = useState(false);
    const open = row?.open ?? null;

    const go = (next: SetupFactsRow) => {
        setRow(next);
        void writeSetupFacts(next);
    };

    useEffect(() => {
        let live = true;
        openingRow(counts.country)
            .catch((): SetupFactsRow => ({ homeShown: false, open: null }))
            .then((next) => {
                if (!live) return;
                setWords(next.draft ?? '');
                go(next);
            });
        return () => {
            live = false;
        };
        // Decided once, when the page opens.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const openId = open?.id;
    useEffect(() => (openId ? holdFactOnScreen(openId) : undefined), [openId]);

    const cards = useFactCards(`${open?.stage ?? 'ask'}:${openId ?? ''}`, true);
    const fact = facts?.find((f) => f.id === openId);
    // The open fact went while it was open: the question, never a blank page.
    const gone = !!openId && !!facts && !fact;
    useEffect(() => {
        if (!gone || !row) return undefined;
        const id = setTimeout(() => go({ ...row, open: null }), GONE_AFTER_MS);
        return () => clearTimeout(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gone]);

    useCloseOnBack(open?.stage === 'news', () => {
        if (row?.open) go({ ...row, open: { ...row.open, stage: 'topics' } });
    });
    // Home's topics are not caught: the flow goes back and nothing is deleted.
    useCloseOnBack(open?.stage === 'topics' && (!!open.words || !!open.asked), () => {
        if (!row?.open) return;
        const { id, created, words: typed, asked, home } = row.open;
        setWords(typed);
        // The home question's own fact: taken back, and asked again.
        go({ ...row, open: null, ...(asked ? { homeShown: false } : { draft: typed }) });
        if (!created) return;
        // The next save waits for this one, or it would be handed the fact that is going.
        setUndoing(true);
        void takeBack(id, home).finally(() => setUndoing(false));
    });

    if (!row || !facts) {
        return (
            <View style={styles.centre} testID="setup-facts">
                <MeraLogo size={56} animated scrollCards />
            </View>
        );
    }

    const remove = async (item: Fact) => {
        if (!(await confirmDeleteFact(item, t)) || !isHome(item)) return;
        // Removing the home is final: it is not written again.
        setLastShown((shown) => (shown?.id === item.id ? null : shown));
        setRow((current) => {
            const next = { ...current, homeShown: true, open: current?.open ?? null };
            void writeSetupFacts(next);
            return next;
        });
    };
    // Asked until it is answered or skipped, and never of a reader who has a home.
    // While a home answer is being taken back its fact is still on file.
    if (!open && !row.homeShown && (undoing || !facts.some(isHome))) {
        return (
            <AskHome
                country={counts.country}
                busy={undoing}
                onSaved={(next) => go({ ...row, homeShown: true, open: next })}
                onSkip={() => go({ ...row, homeShown: true })}
            />
        );
    }
    const card = (item: Fact, folded: boolean) => (
        <Animated.View key={item.id} layout={motion ? LinearTransition.duration(150) : undefined}>
            <FactCard {...cards(item).props} folded={folded} onRemove={() => void remove(item)} />
        </Animated.View>
    );

    if (!open) {
        const newest = facts.reduce<Fact | undefined>((a, b) => (!a || Date.parse(b.createdAt) > Date.parse(a.createdAt) ? b : a), undefined);
        return (
            <Ask
                country={counts.country}
                busy={undoing}
                words={words}
                setWords={(next) => {
                    setWords(next);
                    // Kept in step with the field once there is one to keep.
                    if (row.draft !== undefined) keepDraft(next);
                }}
                onHandIn={keepDraft}
                cards={facts.map((f) => card(f, keyboard > 0 || (facts.length > 2 && f.id !== newest?.id)))}
                hasHome={facts.some(isHome)}
                onSaved={(next) => {
                    setWords('');
                    go({ ...row, open: next, draft: undefined });
                }}
                // A home put back is another row: the one shown before is not offered again.
                onShowNews={lastShown && facts.some((f) => f.id === lastShown.id) ? () => go({ ...row, open: lastShown }) : null}
                onDone={onDone}
            />
        );
    }
    if (!fact) return <View style={styles.root} testID="setup-facts" />;

    // Above the reader's own fact stands home's card.
    const home = open.words ? facts.find((f) => isHome(f) && f.id !== fact.id) : undefined;
    const top = home ? <View style={styles.sides}>{card(home, isTight(height, keyboard) || height < 700)}</View> : null;
    const heading = (
        <Heading key={`${fact.id}:${open.stage}`}>
            <TranslatableDynamic
                // News has no scroller of its own around the heading: it must not push the news off.
                numberOfLines={open.stage === 'news' ? 3 : undefined}
                maxFontSizeMultiplier={SHEET_MAX_SCALE}
                text={sentenceCase(fact.statement)}
                textLanguage="en"
                style={{ ...styles.heading, color: colors.ink, ...dir.text }}
                failedGlyph="decorative"
            />
        </Heading>
    );

    if (open.stage === 'news') {
        return (
            <Animated.View key={`news:${fact.id}`} style={styles.root} entering={appearIn()} testID="setup-facts-news">
                {top}
                {heading}
                <FactNews
                    fact={fact}
                    state={cards(fact)}
                    onContinue={() => {
                        if (!open.words) {
                            setLastShown(open);
                            go({ ...row, open: null });
                        } else onDone();
                    }}
                />
            </Animated.View>
        );
    }
    return (
        <Topics
            key={fact.id}
            fact={fact}
            state={cards(fact)}
            skillId={open.skillId}
            top={top}
            heading={heading}
            onContinue={() => go({ ...row, open: { ...open, stage: 'news' } })}
        />
    );
}

function AskHome({
    country,
    busy,
    onSaved,
    onSkip,
}: {
    country: string | null;
    /** A fact is being taken back. */
    busy: boolean;
    onSaved: (open: OpenFact) => void;
    onSkip: () => void;
}) {
    const { t } = useTranslation();
    const [town, setTown] = useState<HomeTown | null>();
    useEffect(() => {
        void readHomeTown().then(setTown);
    }, []);
    const saving = useRef(false);
    const save = async (statement: string) => {
        if (saving.current || busy) return;
        saving.current = true;
        try {
            const { before, savedFacts } = await inHomeQueue(async () => {
                const before = await getFacts();
                // A home that landed meanwhile (a trial started): the reader's pick replaces it.
                const old = before.find(isHome);
                const commit = { statement, questionnaire: { attribute: CANONICAL_LOCATION_KEY }, skillId: 'topics/residence', replaces: old?.id };
                return { before, ...(await commitFactChoices([commit])) };
            });
            const id = savedFacts[0]?.id;
            if (!id) throw new Error('not saved');
            const old = before.find(isHome);
            onSaved({
                id,
                stage: 'topics',
                created: !before.some((f) => f.id === id),
                words: '',
                asked: true,
                skillId: 'topics/residence',
                home: old && old.id !== id ? { statement: old.statement, attribute: old.questionnaireAttribute ?? null } : null,
            });
        } catch {
            logger.warn('[onboarding] fact not saved');
            toastManager.showError(t('onboarding.v2.facts.saveFailed'), '');
        } finally {
            saving.current = false;
        }
    };
    if (town === undefined) return <View style={styles.root} testID="setup-facts" />;
    return (
        <View style={[styles.root, styles.sides]} testID="setup-facts-home">
            <PlaceStep
                kind="home"
                country={country}
                town={town?.countryCode === country ? town : null}
                busy={busy}
                onPick={(statement) => void save(statement)}
                onSkip={onSkip}
            />
        </View>
    );
}

/** Takes screen reader focus when it appears. */
function Heading({ children }: { children: React.ReactNode }) {
    const ref = useRef<React.ComponentRef<typeof View>>(null);
    useEffect(() => {
        if (ref.current) AccessibilityInfo.sendAccessibilityEvent(ref.current, 'focus');
    }, []);
    return (
        <View ref={ref} accessible accessibilityRole="header" style={styles.sides}>
            {children}
        </View>
    );
}

function Topics({
    fact,
    state,
    skillId,
    top,
    heading,
    onContinue,
}: {
    fact: Fact;
    state: FactCardState;
    skillId?: string;
    top: React.ReactNode;
    heading: React.ReactNode;
    onContinue: () => void;
}) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const insets = useSafeAreaInsets();
    const finding = state.progress === 'finding';
    const failed = state.progress === 'failed' || (state.progress === 'offline' && !state.hasTopics);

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
    useContinue(slow || failed || !(mark || findingMore) ? { enabled: true, onPress: onContinue } : null);

    const status = t(mark ? 'onboarding.v2.topics.thinking' : failed ? 'chatTopics.failed' : 'onboarding.v2.topics.line');
    useEffect(() => {
        AccessibilityInfo.announceForAccessibility(status);
    }, [status]);

    const retry = () => void retryTopicGeneration(fact.id, fact.statement, skillId);
    useOnReconnect(failed, retry);

    return (
        <ScrollView
            style={styles.root}
            contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + CONTINUE_CLEARANCE }]}
            keyboardShouldPersistTaps="handled"
            testID="setup-facts-topics"
        >
            {top}
            {heading}
            {mark ? (
                <View
                    accessible
                    accessibilityRole="progressbar"
                    accessibilityLabel={t('onboarding.v2.topics.thinking')}
                    style={styles.thinking}
                    testID="onboarding-thinking"
                >
                    <MeraLogo size={96} animated scrollCards />
                    <Text style={[styles.line, styles.centred, { color: colors.ink2 }]}>{t('onboarding.v2.topics.thinking')}</Text>
                </View>
            ) : failed ? (
                <View style={[styles.sides, styles.failed]}>
                    <Text style={[styles.line, { color: colors.ink2 }, dir.text]}>{t('chatTopics.failed')}</Text>
                    <Pressable
                        onPress={retry}
                        accessibilityRole="button"
                        accessibilityLabel={t('trackedStories.tryAgain')}
                        style={[styles.retry, { borderColor: colors.line, alignSelf: dir.flip ? 'flex-end' : 'flex-start' }]}
                        testID="setup-facts-retry"
                    >
                        <Text style={[styles.line, { color: colors.ink }]}>{t('trackedStories.tryAgain')}</Text>
                    </Pressable>
                </View>
            ) : (
                <View style={[styles.sides, styles.topics]}>
                    <Text style={[styles.faint, { color: colors.ink3 }, dir.text]}>{t('onboarding.v2.topics.line')}</Text>
                    <ChatTopicsCard
                        factId={fact.id}
                        factStatement={fact.statement}
                        topicSkillId={skillId}
                        onboarding
                        onFindingMoreChange={setFindingMore}
                    />
                </View>
            )}
        </ScrollView>
    );
}

function Ask({
    country,
    busy,
    words,
    setWords,
    onHandIn,
    cards,
    hasHome,
    onSaved,
    onShowNews,
    onDone,
}: {
    country: string | null;
    /** A fact is being taken back. */
    busy: boolean;
    words: string;
    setWords: (words: string) => void;
    onHandIn: (words: string) => void;
    cards: React.ReactNode[];
    hasHome: boolean;
    onSaved: (open: OpenFact) => void;
    onShowNews: (() => void) | null;
    onDone: () => void;
}) {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const keyboard = useKeyboardHeight();
    const read = useReadFacts();
    const facts = read ?? [];
    const starts = useStarterStarts();
    const language = useAppLanguage();
    const field = useRef<React.ComponentRef<typeof TextInput>>(null);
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
            const { before, commit, old, savedFacts } = await inHomeQueue(async () => {
                // What it replaces is chosen at the save's turn: a home may have landed while it waited.
                const before = await getFacts();
                const commit = factCommit(r, statement);
                if (commit.questionnaire) {
                    const stored = before.map((f) => ({ id: f.id, statement: f.statement, attribute: f.questionnaireAttribute ?? null }));
                    const { replacesFactId } = factChoiceFor(statement, stored, { typed: text, skillId: commit.skillId });
                    const home = before.find((f) => f.id === replacesFactId);
                    // Only the home the reading named, or the country's own: nothing goes unasked.
                    const goes =
                        home &&
                        (home.id === r.landing.replacesFactId ||
                            isCountryStepFact({ statement: home.statement, questionnaireAttribute: home.questionnaireAttribute }, country));
                    commit.replaces = goes ? home.id : undefined;
                }
                const old = before.find((f) => f.id === commit.replaces);
                return { before, commit, old, ...(await commitFactChoices([commit])) };
            });
            const id = savedFacts[0]?.id;
            if (!id) throw new Error('not saved');
            onSaved({
                id,
                stage: 'topics',
                // A statement already on file gives the old fact back: Back must not delete it.
                created: !before.some((f) => f.id === id),
                words: text,
                skillId: commit.skillId,
                home: old ? { statement: old.statement, attribute: old.questionnaireAttribute ?? null } : null,
            });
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
        onHandIn(words);
        setLateFor(null);
        setHanded(text);
    };
    useEffect(() => {
        if (!waiting) return undefined;
        const id = setTimeout(() => setLateFor(handed), READING_WAIT_MS);
        return () => clearTimeout(id);
    }, [waiting, handed]);
    useEffect(() => {
        if (!waiting || busy || saving.current) return;
        const late = lateFor === handed;
        if (!read || (readings.loading && !late)) return;
        const replaced = facts.find((f) => f.id === readings.landing.replacesFactId);
        if (replaced && !readings.split && !isCountryStepFact({ statement: replaced.statement, questionnaireAttribute: replaced.attribute }, country)) {
            setConflict({ readings, before: facts.map((f) => f.id) });
            return;
        }
        const suggestion = suggestionOf(readings);
        if (suggestion === null) void save(readings, readings.saveAs);
        else setBox({ readings, suggestion });
    });

    const resolved = (r: FactChoiceResolution) => {
        if (r.outcome === 'failed') return failed();
        if (r.outcome === 'skipped' || !r.factId || !conflict) return takeAway();
        onSaved({
            id: r.factId,
            stage: 'topics',
            created: !conflict.before.includes(r.factId),
            words: text,
            skillId: conflict.readings.roles[conflict.readings.options.indexOf(r.statement)]?.skillId ?? undefined,
            home: r.outcome === 'replaced' && r.replaced ? r.replaced : null,
        });
    };

    // The question opening is said by moving to its field (no keyboard comes up).
    useEffect(() => {
        if (field.current) AccessibilityInfo.sendAccessibilityEvent(field.current, 'focus');
    }, []);

    useCloseOnBack(!!box || !!conflict, takeAway);
    useCloseOnBack(!box && !conflict && !!words, () => {
        takeAway();
        setWords('');
    });
    useCloseOnBack(!box && !conflict && !words && !!onShowNews, () => onShowNews?.());

    // Hidden while a handed-in sentence is being read or asked about: that takes 6 s at most.
    useContinue(
        handed === null ? { enabled: true, onPress: () => (startOnly || text.length < 2 ? onDone() : handIn()) } : null,
    );

    return (
        <View style={styles.root} testID="setup-facts">
            <ScrollView
                style={styles.shrink}
                contentContainerStyle={styles.cards}
                keyboardShouldPersistTaps="handled"
                onScroll={notifyScrollTick}
                scrollEventThrottle={16}
                onContentSizeChange={notifyScrollTick}
            >
                {cards}
            </ScrollView>
            <ScrollView
                // The list ends above the floating Continue, so no line shows through or around it. The room stays while
                // Continue is hidden, or the field would move as a sentence is sent.
                testID="setup-facts-ask"
                style={[styles.ask, { marginBottom: CONTINUE_CLEARANCE + (keyboard > 0 ? 0 : insets.bottom) }]}
                contentContainerStyle={styles.askContent}
                keyboardShouldPersistTaps="handled"
            >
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
                    hasHome={hasHome}
                    place={town && town.countryCode === country ? town.city : country ? countryInSentence(country, language) : undefined}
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
                        <MeraLogo size={56} animated scrollCards />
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
                        onResolved={resolved}
                    />
                ) : null}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, paddingTop: 8 },
    centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    sides: { paddingHorizontal: 20 },
    scroll: { gap: 16 },
    // The question's size (BlankSentence).
    heading: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
    thinking: { alignItems: 'center', gap: 16, paddingVertical: 32 },
    line: { fontSize: 17, lineHeight: 24 },
    centred: { textAlign: 'center' },
    failed: { gap: 12 },
    retry: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1, borderRadius: 22 },
    topics: { gap: 12 },
    faint: { fontSize: 14, lineHeight: 20 },
    shrink: { flexGrow: 0, flexShrink: 1 },
    cards: { paddingHorizontal: 20 },
    // The question stays in view however many cards sit above. It takes what the cards leave: sized by its
    // own content it shared the shortage with them and cut the card off.
    ask: { flex: 1, minHeight: 220 - CONTINUE_CLEARANCE },
    askContent: { paddingHorizontal: 20, gap: 18 },
    waiting: { alignItems: 'center', paddingVertical: 24 },
});
