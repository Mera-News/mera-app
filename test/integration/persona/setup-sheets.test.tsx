// Stories and Profile during setup: the app's own sheets with setup's card in them, what a pick or a saved
// fact does to the sheet, and the two pages that open nothing. The host, sheets, steps, pages, database and
// fact writers are real; the model, the follow writer, the headlines and the topic run are faked at their
// edges. The setup host is stood in for by its two handlers.
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { router } from 'expo-router';

import AppSheetHost from '@/components/custom/sheets/AppSheetHost';
import { openAddFactSheet, openFollowSheet, useAppSheet } from '@/components/custom/sheets/sheet-store';
import TrackedStoriesScreen from '@/components/custom/tracked-stories/TrackedStoriesScreen';
import ProfileHub from '@/components/custom/you/ProfileHub';
import { addFact, getFacts } from '@/lib/database/services/fact-service';
import database from '@/lib/database';
import { completeTopicGeneration, failTopicGeneration } from '@/lib/database/services/topic-generation-status-service';
import logger from '@/lib/logger';
import { trackStory } from '@/lib/database/services/tracked-story-service';
import { CANONICAL_LOCATION_KEY } from '@/lib/mera-harness/core/combined-fact';
import { saveOnboardingCountry } from '@/lib/onboarding-data/answers';
import { beginSetup, endSetup, setSetupAsked, setSetupHandlers, setSetupStep, type SetupStep } from '@/lib/setup/setup-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { inHomeQueue, writeHomeTown } from '@/lib/subscription/ensure-country-fact';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';
import { settleWrites } from '@/test/integration/data/services/persona/support';
import { Holes, lit, measureAt } from '@/test/integration/persona/setup-holes';

jest.mock('expo-router', () => ({
    ...jest.requireActual('expo-router/react-navigation'),
    router: { push: jest.fn(), back: jest.fn(), canGoBack: () => false },
    useRouter: () => ({ push: jest.fn() }),
    usePathname: () => '/',
    useIsFocused: () => true,
    useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
}));
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/floating-chat/ChatSample', () => ({ __esModule: true, default: () => null, lineMotion: () => ({}) }));
jest.mock('@/components/custom/TranslatableDynamic', () => {
    const { Text } = require('react-native');
    return {
        __esModule: true,
        default: ({ text, maxFontSizeMultiplier }: { text: string; maxFontSizeMultiplier?: number }) => (
            <Text maxFontSizeMultiplier={maxFontSizeMultiplier}>{text}</Text>
        ),
    };
});
// RN's Modal pulls an untransformed native spec; this one reports the dismissal as iOS does.
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const R = jest.requireActual('react');
    const { View } = jest.requireActual('react-native');
    const MockModal = ({ visible, children, onDismiss }: { visible: boolean; children: React.ReactNode; onDismiss?: () => void }) => {
        const was = R.useRef(visible);
        R.useEffect(() => {
            if (was.current && !visible) onDismiss?.();
            was.current = visible;
        }, [visible, onDismiss]);
        return visible ? <View>{children}</View> : null;
    };
    return { __esModule: true, default: MockModal };
});
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireActual('react-native-reanimated/mock');
    return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => false };
});
const mockClean = jest.fn(async (): Promise<unknown> => null);
const mockFollow = jest.fn(async (_s: unknown): Promise<'followed' | 'already'> => 'followed');
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    cleanFact: () => mockClean(),
    useOnboardingModelReach: () => 'cloud',
    followOnboardingStory: (s: unknown) => mockFollow(s),
    warmWorldStories: () => undefined,
    suggestFollowIdeas: async () => ({ rows: [{ label: 'Strike at Rotterdam port', search: 'Strike at Rotterdam port' }], complete: true }),
}));
jest.mock('@/components/custom/onboarding/flow/hot-topics', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/hot-topics'),
    useTrendingNow: () => ({ rows: ['ECB rate decision'], settled: true }),
    useTrendingThisYear: () => [],
}));
jest.mock('@/lib/onboarding-data/news-fetch', () => ({
    ...jest.requireActual('@/lib/onboarding-data/news-fetch'),
    useHeadlineGroup: (code: string | null) => ({
        status: 'ready',
        articles: code ? [{ _id: 'nl-1', title: 'Havenstaking Rotterdam' }] : [{ _id: 'w-1', title: 'Rates held' }],
        retry: () => undefined,
    }),
}));
const mockRetry = jest.fn();
jest.mock('@/lib/chat-tools/tool-handlers', () => ({
    ...jest.requireActual('@/lib/chat-tools/tool-handlers'),
    triggerTopicGeneration: jest.fn(),
    retryTopicGeneration: (...args: unknown[]) => mockRetry(...args),
}));
jest.mock('@/lib/database/services/geo-derivation-service', () => ({
    ...jest.requireActual('@/lib/database/services/geo-derivation-service'),
    runGeoDerivationSweep: jest.fn(async () => undefined),
}));
jest.mock('@/lib/database/services/topic-planning-service', () => ({
    ...jest.requireActual('@/lib/database/services/topic-planning-service'),
    generateMoreAndWait: () => new Promise(() => undefined),
}));

const onContinue = jest.fn();
const startSetup = (step: SetupStep) => {
    beginSetup('user-1');
    setSetupStep(step);
    setSetupHandlers({ onContinue, onBack: jest.fn() });
};

const hidden = { includeHiddenElements: true };
const find = (id: string) => screen.findByTestId(id, hidden, { timeout: 8000 });
const query = (id: string) => screen.queryByTestId(id, hidden);
const pause = (ms = 100) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
const press = async (id: string) => {
    const node = await find(id);
    await act(async () => void fireEvent.press(node));
};
const closed = () => waitFor(() => expect(useAppSheet.getState().sheet).toBeNull(), { timeout: 8000 });
const openSheet = async (open: () => void) => {
    await render(
        <GestureHandlerRootView>
            <AppSheetHost />
        </GestureHandlerRootView>,
    );
    await act(async () => open());
    await pause();
};
const handIn = async (words: string) => {
    await fireEvent.changeText(await find('setup-facts-field-input'), words);
    await press('setup-facts-field-check');
};
const reads = (statement: string, extra: object = { same: true, skillId: 'topics/hobby' }) =>
    mockClean.mockResolvedValue([{ statement, ...extra }]);
const statements = async () => (await getFacts()).map((f) => f.statement).sort();
const topicsLand = async (statement: string) => {
    await waitFor(async () => expect(await statements()).toContain(statement), { timeout: 8000 });
    const { id } = (await getFacts()).find((f) => f.statement === statement)!;
    await act(async () => void (await completeTopicGeneration(id, ['dikes', 'cycling'])));
};
const starters = () => screen.queryAllByTestId(/^fact-starter-\d/).map((n) => n.props.accessibilityLabel as string);

const glow = (name: string) => screen.queryByTestId(`setup-glow-${name}`, hidden);

jest.setTimeout(60_000);
beforeAll(initI18nEn);
beforeEach(() => {
    useAppSheet.setState({ sheet: null, closing: false });
    mockClean.mockReset().mockResolvedValue(null);
    mockFollow.mockReset().mockResolvedValue('followed');
    onContinue.mockReset();
    measureAt(14, 120, 374, 52);
    mockRetry.mockClear();
    useNetworkStore.setState({ isConnected: true, serverReachable: true });
});
afterEach(async () => {
    await act(async () => endSetup());
    await settleWrites();
});

/** The follow question with its sheet open; today's stories need the answer to question 1. */
const openFollow = async () => {
    await saveOnboardingCountry('NL');
    startSetup('follow');
    await openSheet(openFollowSheet);
};

describe('the follow sheet', () => {
    it('has the card; a pick follows once and the sheet closes, with no "Following"', async () => {
        await openFollow();
        expect(await screen.findByText('Follow stories here', hidden)).toBeTruthy();
        await find('onboarding-follow-hot-0');
        // Its own window, its own light: the stories next, the field works too, and none at "are you sure".
        expect([!!glow('rows-next'), !!glow('blank-marked')]).toEqual([true, true]);
        await act(async () => setSetupAsked(true));
        expect(glow('rows-next') ?? glow('blank-marked')).toBeNull();
        await press('onboarding-follow-hot-0');
        await closed();
        expect(mockFollow).toHaveBeenCalledTimes(1);
        expect(screen.queryByText('Following Strike at Rotterdam port', hidden)).toBeNull();
        expect(query('sheet-follow-done')).toBeNull();
    });

    it('a follow that fails stays open with the rows back', async () => {
        const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
        mockFollow.mockRejectedValue(new Error('no'));
        await openFollow();
        await press('onboarding-follow-hot-0');
        expect(error).toHaveBeenCalledWith('Couldn\'t follow that. Try another.', '');
        expect(await find('onboarding-follow-hot-0')).toBeTruthy();
        expect(useAppSheet.getState()).toMatchObject({ sheet: { kind: 'follow' }, closing: false });
    });

    it('a story already followed closes too', async () => {
        mockFollow.mockResolvedValue('already');
        await openFollow();
        await press('onboarding-follow-hot-0');
        await closed();
    });

    it('Continue asks once with the sheet open; the sheet leaves when the question changes', async () => {
        onContinue.mockImplementationOnce(() => setSetupAsked(true)).mockImplementationOnce(() => setSetupStep('notifications'));
        await openFollow();
        await press('setup-continue');
        expect(await screen.findByText('You can follow stories here. Are you sure you want to skip it?', hidden)).toBeTruthy();
        expect(useAppSheet.getState().closing).toBe(false);
        await press('setup-continue');
        await closed();
        expect(query('sheet-follow')).toBeNull();
    });
});

/** The profile question with its sheet open. Mera reads a sentence only for a reader with a country. */
const openFact = async () => {
    await saveOnboardingCountry('NL');
    startSetup('facts');
    await openSheet(openAddFactSheet);
};

describe('the fact sheet', () => {
    it('opened again after an add has no card', async () => {
        await addFact('Rows on Sundays');
        await openFact();
        await find('setup-facts-field-input');
        await find('fact-starters');
        await pause();
        expect(query('setup-card')).toBeNull();
    });

    it('the first fact shows its topics with their own Continue and no card; the check saved it', async () => {
        reads('Zebra keeps bees');
        await openFact();
        expect(await screen.findByText('Tell Mera about yourself', hidden)).toBeTruthy();
        await find('fact-starters');
        expect([!!glow('rows-next'), !!glow('blank-marked')]).toEqual([true, true]);
        expect(StyleSheet.flatten((await find('setup-facts')).props.style).paddingTop).toBeUndefined();
        await handIn('zebra keeps bees');
        await topicsLand('Zebra keeps bees');
        await find('chat-topics-card');
        // The heading sits where the sheet's body starts, as drawn.
        expect(StyleSheet.flatten((await find('setup-facts-topics')).props.style).paddingTop).toBeUndefined();
        expect(query('setup-card')).toBeNull();
        expect(query('sheet-fact-done')).toBeNull();
        // The drawing's pill, with the card's text size.
        const button = await find('sheet-fact-continue');
        expect(StyleSheet.flatten(button.props.style).minHeight).toBe(52);
        expect(StyleSheet.flatten(within(button).getByText('Continue', hidden).props.style)).toMatchObject({ fontSize: 17, lineHeight: 24 });
        // At the largest text setting these grow no further than the sheet's other text: the title stays largest.
        for (const words of ['Mera will track these for you', 'dikes', 'Find more topics', 'Continue']) {
            expect([words, (await screen.findByText(words, hidden)).props.maxFontSizeMultiplier]).toEqual([words, 1.4]);
        }
        expect(useAppSheet.getState().closing).toBe(false);
        // The way on is lit at once.
        await fireEvent(button.parent!, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 362, height: 52 } } });
        expect(query('setup-ray') ?? query('setup-ray-still')).toBeTruthy();
        await press('sheet-fact-continue');
        await closed();
        expect(await statements()).toEqual(['Zebra keeps bees']);
    });

    it('from the second fact on the sheet closes at once', async () => {
        await addFact('Rows on Sundays');
        reads('Zebra keeps bees');
        await openFact();
        await handIn('zebra keeps bees');
        await closed();
        expect(await statements()).toEqual(['Rows on Sundays', 'Zebra keeps bees']);
        expect(query('chat-topics-card')).toBeNull();
    });

    it('pulled down on the topics page, the fact is kept', async () => {
        reads('Zebra keeps bees');
        await openFact();
        await handIn('zebra keeps bees');
        await topicsLand('Zebra keeps bees');
        await find('chat-topics-card');
        await press('sheet-fact-scrim');
        await closed();
        expect(await statements()).toEqual(['Zebra keeps bees']);
    });

    it('pulled down while Mera reads, the words are saved as written', async () => {
        mockClean.mockImplementation(() => new Promise(() => undefined));
        await openFact();
        await handIn('zebra keeps bees');
        await find('setup-facts-waiting');
        await press('sheet-fact-scrim');
        await closed();
        await waitFor(async () => expect(await statements()).toEqual(['Zebra keeps bees']), { timeout: 3000 });
    });

    const pullDownOnReading = async (words: string) => {
        mockClean.mockImplementation(() => new Promise(() => undefined));
        await openFact();
        await handIn(words);
        await find('setup-facts-waiting');
        await press('sheet-fact-scrim');
        await closed();
    };
    const keys = async () => (await getFacts()).map((f) => [f.statement, f.questionnaireAttribute || null]).sort();

    it('pulled down while Mera reads a home, it is saved as the home', async () => {
        await pullDownOnReading('I live in Amsterdam');
        await waitFor(async () => expect(await keys()).toEqual([['I live in Amsterdam', CANONICAL_LOCATION_KEY]]), { timeout: 3000 });
    });

    it('pulled down on a second home, the first one stays and the words are an ordinary fact', async () => {
        await addFact('Lives in Alphaville', {}, { attribute: CANONICAL_LOCATION_KEY });
        await pullDownOnReading('I live in Betatown');
        await waitFor(
            async () =>
                expect(await keys()).toEqual([
                    ['I live in Betatown', null],
                    ['Lives in Alphaville', CANONICAL_LOCATION_KEY],
                ]),
            { timeout: 3000 },
        );
    });

    it('"Did you mean" saves the reading the reader takes', async () => {
        await addFact('Rows on Sundays');
        reads('Keeps bees', { skillId: 'topics/hobby' });
        await openFact();
        await handIn('i do bees');
        await press('setup-fact-suggestion-use');
        await closed();
        expect(await statements()).toEqual(['Keeps bees', 'Rows on Sundays']);
    });

    it('a second home asks before it replaces', async () => {
        await addFact('Lives in Alphaville', {}, { attribute: CANONICAL_LOCATION_KEY });
        reads('Lives in Betatown', { same: true, skillId: 'topics/residence' });
        await openFact();
        await handIn('i live in Betatown');
        await find('fact-choice-replaces-0');
        expect(await statements()).toEqual(['Lives in Alphaville']);
        await press('fact-choice-add-0');
        await closed();
        expect(await statements()).toEqual(['Lives in Betatown']);
    });

    it('two facts in one sentence: the words are kept, without a box', async () => {
        mockClean.mockResolvedValue([{ statement: 'Keeps bees', same: true }, { statement: 'Rows', part: 1 }]);
        await openFact();
        await handIn('i keep bees and i row');
        await topicsLand('I keep bees and i row');
        await find('chat-topics-card');
        expect(query('setup-fact-suggestion')).toBeNull();
    });

    it('a reading that does not come: the own words after 6 s', async () => {
        await addFact('Rows on Sundays');
        mockClean.mockImplementation(() => new Promise(() => undefined));
        await openFact();
        const before = Date.now();
        await handIn('i do bees');
        await waitFor(() => expect(useAppSheet.getState().sheet).toBeNull(), { timeout: 9000 });
        expect(Date.now() - before).toBeGreaterThanOrEqual(5900);
        expect(await statements()).toEqual(['I do bees', 'Rows on Sundays']);
    });

    it('whether it is the first fact is read when the save gets its turn', async () => {
        reads('Zebra keeps bees');
        await openFact();
        let release!: () => void;
        const held = new Promise<void>((resolve) => (release = resolve));
        // Another writer (a trial's home) is in the queue ahead of the save.
        void inHomeQueue(async () => {
            await held;
            await addFact('Rows on Sundays');
        });
        await handIn('zebra keeps bees');
        await pause(300);
        await act(async () => release());
        await closed();
        expect(await statements()).toEqual(['Rows on Sundays', 'Zebra keeps bees']);
    });

    it('topics slow for 8 s bring Continue; a failed run says so and tries again, also back online', async () => {
        const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
        reads('Zebra keeps bees');
        await openFact();
        await handIn('zebra keeps bees');
        await find('onboarding-thinking');
        expect(query('sheet-fact-continue')).toBeNull();
        expect(query('setup-card')).toBeNull();
        const before = Date.now();
        await waitFor(() => expect(query('sheet-fact-continue')).toBeTruthy(), { timeout: 10_000 });
        expect(Date.now() - before).toBeGreaterThanOrEqual(7000);
        const { id } = (await getFacts())[0];
        await act(async () => void (await failTopicGeneration(id, 'down')));
        await press('setup-facts-retry');
        expect(mockRetry).toHaveBeenCalledTimes(1);
        expect(said).toHaveBeenCalledWith("Couldn't find topics.");
        await act(async () => useNetworkStore.setState({ isConnected: false }));
        await act(async () => useNetworkStore.setState({ isConnected: true }));
        expect(mockRetry).toHaveBeenCalledTimes(2);
    });

    it('a save that fails says so and keeps the words; no fact text reaches a log or a testID', async () => {
        const target = logger as unknown as Record<string, (...args: unknown[]) => void>;
        const spies = Object.keys(target).filter((k) => typeof target[k] === 'function').map((k) => jest.spyOn(target, k));
        const error = jest.spyOn(toastManager, 'showError').mockImplementation(() => undefined);
        reads('Zebra keeps bees');
        await openFact();
        await find('fact-starters');
        const write = jest.spyOn(database, 'write').mockRejectedValue(new Error('Zebra keeps bees'));
        await handIn('zebra keeps bees');
        await waitFor(() => expect(error).toHaveBeenCalledWith("Couldn't save this fact. Try again.", ''), { timeout: 4000 });
        write.mockRestore();
        expect((await find('setup-facts-field-input')).props.value).toBe('zebra keeps bees');
        expect(spies.flatMap((s) => s.mock.calls).map(String).join()).not.toMatch(/zebra/i);
        expect(screen.queryAllByTestId(/zebra/i, hidden)).toEqual([]);
        spies.forEach((s) => s.mockRestore());
    });

    it('offers "I live in" only with an answer to question 1', async () => {
        startSetup('facts');
        await openSheet(openAddFactSheet);
        await find('fact-starters');
        expect(starters().filter((s) => s.startsWith('I live in'))).toEqual([]);
        await press('sheet-fact-scrim');
        await closed();
        await saveOnboardingCountry('NL');
        await writeHomeTown({ countryCode: 'NL', region: 'North Holland', city: 'Amsterdam', normalized: 'amsterdam' });
        await act(async () => openAddFactSheet());
        await waitFor(() => expect(starters()[0]).toBe('I live in Amsterdam'));
    });
});

describe('the Stories page', () => {
    it('keeps the minus; a row opens nothing and no Trending shows', async () => {
        await trackStory({ articleId: 'a1', title: 'Port strike', originSurface: 'chat', topicText: 'Port strike in Rotterdam' });
        startSetup('follow');
        await render(<TrackedStoriesScreen />);
        const title = await screen.findByText('Port strike in Rotterdam', hidden);
        await act(async () => void fireEvent.press(title));
        await act(async () => void fireEvent(title, 'longPress'));
        await pause();
        expect(router.push).not.toHaveBeenCalled();
        expect(query('tracked-stories-stop')).toBeNull();
        expect(query('stories-trending-title')).toBeNull();
        expect(screen.getByTestId(/^tracked-story-unfollow-/)).toBeTruthy();
    });

    it('with nothing followed, no link leaves the page', async () => {
        startSetup('follow');
        await render(<TrackedStoriesScreen />);
        await find('tracked-stories-empty');
        expect(query('tracked-stories-learn')).toBeNull();
    });
});

describe('the Profile page', () => {
    const header = { scrollHandler: () => undefined, headerHeight: 0, hidden: { value: 0 }, reveal: () => undefined } as never;

    it('keeps the add row and the minus; a fact opens nothing and there are no settings rows', async () => {
        await addFact('Rows on Sundays');
        startSetup('facts');
        await render(
            <>
                <ProfileHub header={header} active />
                <Holes />
            </>,
        );
        const title = await screen.findByText('Rows on Sundays', hidden);
        await act(async () => void fireEvent.press(title));
        expect(router.push).not.toHaveBeenCalled();
        expect(query('config-publications')).toBeNull();
        expect(screen.getByTestId('profile-facts-add')).toBeTruthy();
        expect(screen.getByTestId(/^fact-card-remove-/)).toBeTruthy();
        // The fact is open to read, and what works beside it is quiet.
        await waitFor(() => expect(Object.values(lit()).sort()).toEqual([null, 'quiet']));
        expect(lit()).toMatchObject({ addFact: 'quiet' });
        expect(glow('minus-quiet')).toBeTruthy();
    });

    it('with no facts, the add row is the one next thing and no link leaves the page', async () => {
        startSetup('facts');
        await render(
            <>
                <ProfileHub header={header} active />
                <Holes />
            </>,
        );
        await find('profile-facts-empty');
        expect(query('facts-empty-learn')).toBeNull();
        expect(query('profile-facts-sample')).toBeNull();
        await waitFor(() => expect(lit()).toEqual({ addFact: 'next' }));
    });
});
