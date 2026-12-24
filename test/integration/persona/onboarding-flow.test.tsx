// The onboarding flow at its seam: the real flow, the real step row and counts on the in-memory
// database, the server faked at the network edge. The ask steps and the news page are stand-ins here
// (each has its own test); this file covers what the flow owns: the page order, the floating Continue,
// Skip, resume, Back and the finish.
import React from 'react';
import { BackHandler, Keyboard, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ONBOARDING_STEPS, dotNumber, firstUnmetStep, isMessageStep, previousStep, skipStep } from '@/components/custom/onboarding/flow/onboarding-step';
import OnboardingFlow from '@/components/custom/onboarding/OnboardingFlow';
import { AccountService } from '@/lib/account-service';
import { addFact, getFacts } from '@/lib/database/services/fact-service';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { followOnboardingStory, saveOnboardingCountry } from '@/lib/onboarding-data/answers';
import { OnboardingStage } from '@/lib/generated/graphql-types';
import * as notificationService from '@/lib/notification-service';
import { initI18nEn } from '@/test/helpers';
import { resetPickSlots } from '@/lib/onboarding-data/slots';

jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('@/lib/onboarding-data/background', () => ({
    startOnboardingBackgroundWork: jest.fn(),
    kickOnboardingFeedSync: jest.fn(),
    releaseCountryRowAfterSweep: jest.fn(async () => undefined),
}));
// Stand-in steps: a button for what each step hands back to the flow, and the Continue it registers.
jest.mock('@/components/custom/onboarding/steps/NotificationsStep', () => ({
    __esModule: true,
    default: ({ onFinish }: { onFinish: (h: number[]) => void }) => {
        const { useContinue: register } = jest.requireActual('@/components/custom/onboarding/flow/continue');
        const { Pressable: P, Text: T } = jest.requireActual('react-native');
        register({ enabled: true, onPress: () => onFinish([8, 18]) });
        return (
            <P testID="stub-finish" onPress={() => onFinish([8, 18])}>
                <T>finish</T>
            </P>
        );
    },
}));
// An ask step: Continue is on once its answer is saved (counts), so a test can leave it off. Like the real
// steps it registers no Continue while its inline news is not on screen (newsSettled false). It prints
// the hot stories the flow hands it.
type StubProps = {
    counts: { country: string | null; follows: number; facts: number };
    onDone: () => void;
    nth?: number;
    newsSettled?: boolean;
    hotTopics?: { rows: unknown[] | null };
};
function mockAsk(needs: (c: StubProps['counts']) => boolean) {
    return {
        __esModule: true,
        default: ({ counts, onDone, nth, newsSettled = true, hotTopics }: StubProps) => {
            const { useContinue: register } = jest.requireActual('@/components/custom/onboarding/flow/continue');
            const { Text: T } = jest.requireActual('react-native');
            register(newsSettled ? { enabled: needs(counts), onPress: onDone } : null);
            return (
                <>
                    <T testID="stub-ask">{`ask ${nth ?? 1}`}</T>
                    <T testID="stub-hot">{String(hotTopics?.rows?.length ?? 'none')}</T>
                </>
            );
        },
    };
}
jest.mock('@/components/custom/onboarding/steps/CountryStep', () => mockAsk((c) => !!c.country));
jest.mock('@/components/custom/onboarding/steps/FollowStep', () => mockAsk((c) => c.follows > 0));
jest.mock('@/components/custom/onboarding/steps/SourcesStep', () => mockAsk(() => true));
jest.mock('@/components/custom/onboarding/parts/NewsPage', () => ({
    __esModule: true,
    // A fact page reports its preview as shown at once (cards or the settled empty line), so Continue shows.
    default: ({ testID, moment, onShownChange }: { testID: string; moment?: string; onShownChange?: (shown: boolean) => void }) => {
        const { Text: T, View: V } = jest.requireActual('react-native');
        jest.requireActual('react').useEffect(() => onShownChange?.(true), [onShownChange]);
        return (
            <V testID={testID}>
                <T testID="stub-moment">{moment ?? ''}</T>
            </V>
        );
    },
}));
// World and country render the World tab's list; this stand-in answers onSettled with mockSettle once per
// mount (null: never answers) and shows the page header the flow hands it.
let mockSettle: 'ready' | 'empty' | 'error' | 'offline' | null = 'empty';
let mockListProps: { scope: { id: string }; onPreviewPress?: () => void }[] = [];
jest.mock('@/components/custom/explore/ScopeArticleList', () => ({
    __esModule: true,
    default: function StubList(props: { scope: { id: string }; leading?: React.ReactNode; onSettled?: (s: string) => void }) {
        const { useEffect } = jest.requireActual('react');
        const { View: V } = jest.requireActual('react-native');
        const { onSettled } = props;
        mockListProps.push(props as never);
        // Once per mount, like the real list.
        useEffect(() => {
            if (mockSettle) onSettled?.(mockSettle);
        }, []); // eslint-disable-line react-hooks/exhaustive-deps
        return <V testID={`stub-list-${props.scope.id}`}>{props.leading}</V>;
    },
}));
// The flow gates a news page's Continue on the group being settled; the flow test has no real feed rows,
// so pageGroup answers mockGroup (an empty group unless a test sets another). An empty country group also
// sends the hot stories straight to the vetted examples, so no model is asked here.
const EMPTY_GROUP = { status: 'empty', cards: [] as unknown[] };
let mockGroup = EMPTY_GROUP;
jest.mock('@/lib/onboarding-data/news-groups', () => {
    const actual = jest.requireActual('@/lib/onboarding-data/news-groups');
    return { ...actual, pageGroup: () => mockGroup };
});

const ZERO = { country: null, follows: 0, facts: 0, sources: 0 };

type BackListener = Parameters<typeof BackHandler.addEventListener>[1];
let backHandlers: BackListener[] = [];
const pressBack = () => act(() => void backHandlers[backHandlers.length - 1]?.({} as never));

beforeAll(initI18nEn);
beforeEach(() => {
    resetPickSlots();
    mockGroup = EMPTY_GROUP;
    mockSettle = 'empty';
    mockListProps = [];
    backHandlers = [];
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
        backHandlers.push(handler);
        return { remove: () => void (backHandlers = backHandlers.filter((h) => h !== handler)) };
    });
    jest.spyOn(AccountService, 'advanceOnboardingStage').mockResolvedValue(undefined as never);
    jest.spyOn(notificationService, 'ensurePushTokenRegistered').mockResolvedValue(undefined as never);
});
afterEach(() => jest.restoreAllMocks());

// The app's root layout provides the gesture root the flow's edge swipe needs.
const open = (onComplete = jest.fn()) =>
    render(
        <GestureHandlerRootView>
            <OnboardingFlow userId="user-1" onComplete={onComplete} />
        </GestureHandlerRootView>,
    );

const full = { country: 'NL', follows: 2, facts: 2, sources: 0 };
const continueState = () => screen.getByTestId('onboarding-continue').props.accessibilityState;

describe('the step rules', () => {
    it('collects no facts: no fact, facts message or recap step exists', () => {
        expect([...ONBOARDING_STEPS]).toEqual(['world', 'country', 'followIntro', 'follow1', 'follow2', 'sources', 'notifications']);
        expect(isMessageStep('followIntro')).toBe(true);
    });

    it('with no row: Meet Mera when nothing is saved, else the first unmet minimum, else Sources', () => {
        expect(firstUnmetStep(ZERO)).toBe('world');
        expect(firstUnmetStep({ ...ZERO, facts: 1 })).toBe('country');
        expect(firstUnmetStep({ ...ZERO, country: 'NL' })).toBe('followIntro');
        // Facts are never a minimum: a follow is enough to reach Sources.
        expect(firstUnmetStep({ ...ZERO, country: 'NL', follows: 1 })).toBe('sources');
    });

    it('Sources follows the second follow, every dotted page has its own dot, and Back from Sources lands on the second follow', () => {
        expect(skipStep('follow2')).toBe('sources');
        expect(dotNumber('sources')).toBe(5);
        expect(dotNumber('notifications')).toBe(6);
        expect(previousStep('sources')).toBe('follow2');
        expect(previousStep('world')).toBeNull();
    });
});

describe('the page order', () => {
    it('walks from the world news to Notifications through every ask and news page', async () => {
        await saveOnboardingCountry('NL');
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        await followOnboardingStory({ label: 'Dutch housing', searchText: 'Dutch housing' });
        await setSetting('onboarding_step', 'world');
        await open();
        await screen.findByTestId('onboarding-news-world');
        // The news page's Continue appears only once its data has settled.
        await screen.findByTestId('onboarding-continue');
        expect(continueState()).toEqual({ disabled: false });
        const to = async (id: string) => {
            await screen.findByTestId('onboarding-continue');
            await fireEvent.press(screen.getByTestId('onboarding-continue'));
            await screen.findByTestId(id);
        };
        // Country and follow show their news inline; no fact pages.
        await to('onboarding-news-country');
        // No success line here: "Mera knows where you live" read as creepy (owner).
        expect(screen.queryByTestId('stub-moment')).toBeNull();
        await to('onboarding-follow-intro');
        await fireEvent.press(screen.getByTestId('onboarding-follow-intro-continue'));
        await screen.findByTestId('onboarding-news-follow1');
        expect(screen.getByTestId('stub-moment').props.children).toBe("Amazing, you followed your first story!");
        await to('onboarding-news-follow2');
        expect(screen.getByTestId('stub-moment').props.children).toBe('Amazing, you followed your second story!');
        await to('onboarding-step-sources');
        expect(screen.queryByTestId('onboarding-step-dots')).not.toBeNull();
        // The one main button: 52 high, no shadow, Notifications' too.
        const button = StyleSheet.flatten(screen.getByTestId('onboarding-continue').props.style);
        expect(button).toMatchObject({ minHeight: 52, borderRadius: 26 });
        expect(button.shadowOpacity).toBeUndefined();
        await to('stub-finish');
        expect(screen.getByTestId('onboarding-continue')).toHaveTextContent('Continue');
        expect(await getSetting('onboarding_step')).toBe('notifications');
    }, 30000);

    it('the country page has no Continue until a country is saved and its list answers', async () => {
        await setSetting('onboarding_step', 'country');
        await open();
        await screen.findByTestId('onboarding-screen');
        // Unanswered, the country shows no news, so no Continue either.
        expect(screen.queryByTestId('onboarding-continue')).toBeNull();
        await act(async () => {
            await saveOnboardingCountry('NL');
        });
        await screen.findByTestId('onboarding-news-country');
        await waitFor(() => expect(continueState()).toEqual({ disabled: false }));
    });

    describe('country and follow show no Continue until their news is on screen', () => {
        const card = { kind: 'headline', key: 'h1', article: { _id: 'h1' } };
        const states: [string, typeof EMPTY_GROUP, boolean][] = [
            ['loading', { status: 'loading', cards: [] }, false],
            ['loading with a card in', { status: 'loading', cards: [card] }, true],
            ['ready with cards', { status: 'ready', cards: [card] }, true],
            ['empty', { status: 'empty', cards: [] }, true],
            ['failed', { status: 'error', cards: [] }, true],
            ['offline', { status: 'offline', cards: [] }, true],
        ];
        it.each([
            ['not answered yet', null, false],
            ['ready', 'ready', true],
            ['empty', 'empty', true],
            ['failed', 'error', true],
            ['offline', 'offline', true],
        ] as const)('country, list %s', async (_label, settle, shown) => {
            mockSettle = settle;
            await saveOnboardingCountry('NL');
            await setSetting('onboarding_step', 'country');
            await open();
            await screen.findByTestId('onboarding-news-country');
            await act(async () => undefined);
            expect(!!screen.queryByTestId('onboarding-continue')).toBe(shown);
        });
        it.each([
            ['not answered yet', null, false],
            ['ready', 'ready', true],
            ['offline', 'offline', true],
        ] as const)('world, list %s', async (_label, settle, shown) => {
            mockSettle = settle;
            await setSetting('onboarding_step', 'world');
            await open();
            await screen.findByTestId('onboarding-news-world');
            await act(async () => undefined);
            expect(!!screen.queryByTestId('onboarding-continue')).toBe(shown);
        });
        it('a new country hides Continue until its own list answers', async () => {
            await saveOnboardingCountry('NL');
            await setSetting('onboarding_step', 'country');
            await open();
            await screen.findByTestId('onboarding-continue');
            mockSettle = null;
            await act(async () => {
                await saveOnboardingCountry('DE');
            });
            await waitFor(() => expect(screen.queryByTestId('onboarding-continue')).toBeNull());
        });
        it.each(states)('follow, news %s', async (_label, group, shown) => {
            mockGroup = group;
            await saveOnboardingCountry('NL');
            await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
            await setSetting('onboarding_step', 'follow1');
            await open();
            await screen.findByTestId('onboarding-news-follow1');
            await act(async () => undefined);
            expect(!!screen.queryByTestId('onboarding-continue')).toBe(shown);
        });
    });

    it('the follow page gets the hot stories: the vetted examples when the country has no headlines', async () => {
        await saveOnboardingCountry('NL');
        await setSetting('onboarding_step', 'follow1');
        await open();
        await screen.findByTestId('stub-ask');
        await waitFor(() => expect(screen.getByTestId('stub-hot')).toHaveTextContent('5'));
    });

    it('a reader who skipped the country still gets the examples on the follow page, in a question area that scrolls', async () => {
        await setSetting('onboarding_step', 'follow1');
        await open();
        await screen.findByTestId('stub-ask');
        await waitFor(() => expect(screen.getByTestId('stub-hot')).toHaveTextContent('5'));
        // Up to ten rows outgrow a small screen: the question area scrolls and a row takes the first tap.
        expect(screen.getByTestId('onboarding-ask-follow1').props.keyboardShouldPersistTaps).toBe('handled');
    });

    it('the world page shows the World list with no success line', async () => {
        await setSetting('onboarding_step', 'world');
        await open();
        await screen.findByTestId('onboarding-news-world');
        expect(screen.queryByTestId('stub-moment')).toBeNull();
        expect(mockListProps.at(-1)?.scope.id).toBe('world');
        expect(typeof mockListProps.at(-1)?.onPreviewPress).toBe('function');
    });

    it('the dots read 6 pages: Sources is 5 of 6, the reminder page 6 of 6', async () => {
        await setSetting('onboarding_step', 'sources');
        await open();
        await screen.findByTestId('onboarding-step-sources');
        expect(screen.getByTestId('onboarding-step-dots').props.accessibilityLabel).toBe('Step 5 of 6');
    });

    it('the reminder page is the last dot, never a second Step 5', async () => {
        await setSetting('onboarding_step', 'notifications');
        await open();
        await screen.findByTestId('stub-finish');
        expect(screen.getByTestId('onboarding-step-dots').props.accessibilityLabel).toBe('Step 6 of 6');
    });
});

describe('skip', () => {
    it('follow2 leads to Sources, Sources to Notifications; every page has Skip', async () => {
        await saveOnboardingCountry('NL');
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        await setSetting('onboarding_step', 'follow1');
        const first = await open();
        await screen.findByTestId('onboarding-news-follow1');
        // Skip sits on every page: follow1 skips its own news page to follow2.
        await fireEvent.press(screen.getByTestId('onboarding-skip'));
        await screen.findByTestId('onboarding-screen');
        first.unmount();

        await setSetting('onboarding_step', 'follow2');
        await open();
        await screen.findByTestId('onboarding-screen');
        await fireEvent.press(screen.getByTestId('onboarding-skip'));
        await screen.findByTestId('onboarding-step-sources');
        await fireEvent.press(screen.getByTestId('onboarding-skip'));
        await screen.findByTestId('stub-finish');
        // Skip on Notifications finishes with no reminder times.
        await act(async () => fireEvent.press(screen.getByTestId('onboarding-skip')));
        await waitFor(async () => expect(await getSetting('onboarding_done')).toBe('true'));
    });
});

describe('resume', () => {
    it('a fresh reader opens on the world page, and the started row is written', async () => {
        await open();
        await screen.findByTestId('onboarding-news-world');
        expect(await getSetting('onboarding_done')).toBe('false');
    });

    it.each(['factsIntro', 'fact1', 'fact1News', 'fact2', 'fact2News', 'recap'])('a stored %s from the old flow reads as none and resumes at the first unmet step', async (old) => {
        await saveOnboardingCountry('NL');
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        await setSetting('onboarding_step', old);
        await open();
        await screen.findByTestId('onboarding-step-sources');
    });

    it('an old round-2 id reads as none: a fact saved with no country opens the country page', async () => {
        await setSetting('onboarding_step', 'follow');
        await addFact('I work as a nurse');
        await open();
        await screen.findByTestId('onboarding-screen');
    });

    it('an old id with the country and a follow saved opens Sources', async () => {
        await saveOnboardingCountry('NL');
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        await setSetting('onboarding_step', 'sourcesIntro');
        await open();
        await screen.findByTestId('onboarding-step-sources');
    });
});

describe('back', () => {
    it('goes one page back through the inline-news pages and does nothing on the first page', async () => {
        await saveOnboardingCountry('NL');
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        await setSetting('onboarding_step', 'sources');
        await open();
        await screen.findByTestId('onboarding-step-sources');

        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-screen');
        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-news-follow1');
        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-follow-intro');
        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-news-country');
        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-news-world');

        await pressBack();
        expect(screen.getByTestId('onboarding-news-world')).toBeTruthy();
    });

    it('goes back on the first tap while the keyboard is up, and closes it', async () => {
        await saveOnboardingCountry('NL');
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        await setSetting('onboarding_step', 'sources');
        await open();
        await screen.findByTestId('onboarding-step-sources');
        const up = jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
        const dismiss = jest.spyOn(Keyboard, 'dismiss');

        await fireEvent.press(screen.getByTestId('onboarding-back'));

        expect(screen.queryByTestId('onboarding-step-sources')).toBeNull();
        expect(dismiss).toHaveBeenCalled();
        up.mockRestore();
        dismiss.mockRestore();
    });
});

describe('country', () => {
    it('saving the country writes the location row and no fact', async () => {
        await saveOnboardingCountry('NL');
        expect(await getFacts()).toHaveLength(0);
    });
});

describe('finish', () => {
    it('is local first: done row written, step row cleared, then onComplete; hours and stage go in the background', async () => {
        const sendHours = jest.spyOn(AccountService, 'updateNotificationPreferences').mockResolvedValue(undefined as never);
        await setSetting('onboarding_step', 'notifications');
        const onComplete = jest.fn();
        await open(onComplete);
        await fireEvent.press(await screen.findByTestId('stub-finish'));

        await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
        expect(await getSetting('onboarding_done')).toBe('true');
        expect(await getSetting('onboarding_step')).toBeNull();
        // Kept in pending_notification_hours first, then sent (UTC) and the row dropped.
        await waitFor(() => expect(sendHours).toHaveBeenCalledWith('user-1', expect.arrayContaining([expect.any(Number)])));
        expect(sendHours.mock.calls[0][1]).toHaveLength(2);
        await waitFor(() => expect(AccountService.advanceOnboardingStage).toHaveBeenCalledWith('user-1', OnboardingStage.Finished));
    });
});
