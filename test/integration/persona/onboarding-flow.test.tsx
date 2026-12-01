// The onboarding flow at its seam: the real flow, the real step row and counts on the in-memory
// database, the server faked at the network edge. The ask steps and the news page are stand-ins here
// (each has its own test); this file covers what the flow owns: the page order, the floating Continue,
// Skip, resume, Back and the finish.
import React from 'react';
import { BackHandler, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { dotNumber, firstUnmetStep, isMessageStep, previousStep, resolveStep } from '@/components/custom/onboarding/flow/onboarding-step';
import OnboardingFlow from '@/components/custom/onboarding/OnboardingFlow';
import { AccountService } from '@/lib/account-service';
import { addFact } from '@/lib/database/services/fact-service';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { followOnboardingStory, saveOnboardingCountry } from '@/lib/onboarding-data/answers';
import { OnboardingStage } from '@/lib/generated/graphql-types';
import * as notificationService from '@/lib/notification-service';
import { initI18nEn } from '@/test/helpers';
import { resetPickSlots } from '@/lib/onboarding-data/slots';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('@/lib/onboarding-data/background', () => ({
    startOnboardingBackgroundWork: jest.fn(),
    kickOnboardingFeedSync: jest.fn(),
    releaseCountryRowAfterSweep: jest.fn(async () => undefined),
}));
// Stand-in steps: a button for what each step hands back to the flow, and the Continue it registers.
jest.mock('@/components/custom/onboarding/steps/MeetMeraStep', () => ({
    __esModule: true,
    default: ({ onStart }: { onStart: () => void }) => {
        const { Pressable: P, Text: T } = jest.requireActual('react-native');
        return (
            <P testID="stub-start" onPress={onStart}>
                <T>start</T>
            </P>
        );
    },
}));
jest.mock('@/components/custom/onboarding/steps/NotificationsStep', () => ({
    __esModule: true,
    default: ({ onFinish }: { onFinish: (h: number[]) => void }) => {
        const { useContinue: register } = jest.requireActual('@/components/custom/onboarding/flow/continue');
        const { Pressable: P, Text: T } = jest.requireActual('react-native');
        register({ enabled: true, label: 'Finish', wide: true, onPress: () => onFinish([8, 18]) });
        return (
            <P testID="stub-finish" onPress={() => onFinish([8, 18])}>
                <T>finish</T>
            </P>
        );
    },
}));
// An ask step: Continue is on once its answer is saved (counts), so a test can leave it off.
function mockAsk(needs: (c: { country: string | null; follows: number; facts: number }) => boolean) {
    return {
        __esModule: true,
        default: ({ counts, onDone, nth }: { counts: { country: string | null; follows: number; facts: number }; onDone: () => void; nth?: number }) => {
            const { useContinue: register } = jest.requireActual('@/components/custom/onboarding/flow/continue');
            const { Text: T } = jest.requireActual('react-native');
            register({ enabled: needs(counts), onPress: onDone });
            return <T testID="stub-ask">{`ask ${nth ?? 1}`}</T>;
        },
    };
}
jest.mock('@/components/custom/onboarding/steps/CountryStep', () => mockAsk((c) => !!c.country));
jest.mock('@/components/custom/onboarding/steps/FollowStep', () => mockAsk((c) => c.follows > 0));
jest.mock('@/components/custom/onboarding/steps/FactsStep', () => mockAsk((c) => c.facts > 0));
jest.mock('@/components/custom/onboarding/steps/SourcesStep', () => mockAsk(() => true));
jest.mock('@/components/custom/onboarding/parts/NewsPage', () => ({
    __esModule: true,
    default: ({ testID, moment }: { testID: string; moment?: string }) => {
        const { Text: T, View: V } = jest.requireActual('react-native');
        return (
            <V testID={testID}>
                <T testID="stub-moment">{moment ?? ''}</T>
            </V>
        );
    },
}));

const ZERO = { country: null, follows: 0, facts: 0, sources: 0 };

type BackListener = Parameters<typeof BackHandler.addEventListener>[1];
let backHandlers: BackListener[] = [];
const pressBack = () => act(() => void backHandlers[backHandlers.length - 1]?.({} as never));

beforeAll(initI18nEn);
beforeEach(() => {
    resetPickSlots();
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
    it('a news page whose answer is missing reads as its ask page', () => {
        expect(resolveStep('countryNews', ZERO)).toBe('country');
        expect(resolveStep('follow1News', ZERO)).toBe('follow1');
        expect(resolveStep('follow2News', { ...ZERO, follows: 1 })).toBe('follow2');
        expect(resolveStep('fact1News', ZERO)).toBe('fact1');
        expect(resolveStep('fact2News', { ...ZERO, facts: 1 })).toBe('fact2');
        expect(resolveStep('fact2News', full)).toBe('fact2News');
    });

    it('with no row: Meet Mera when nothing is saved, else the first unmet minimum, else Sources', () => {
        expect(firstUnmetStep(ZERO)).toBe('meet');
        expect(firstUnmetStep({ ...ZERO, facts: 1 })).toBe('country');
        expect(firstUnmetStep({ ...ZERO, country: 'NL' })).toBe('followIntro');
        expect(firstUnmetStep({ ...ZERO, country: 'NL', follows: 1 })).toBe('factsIntro');
        expect(firstUnmetStep({ country: 'NL', follows: 1, facts: 1, sources: 0 })).toBe('sources');
    });

    it('the recap sits between the second fact page and Sources, has no dots, and Back skips a missing fact page', () => {
        expect(isMessageStep('recap')).toBe(true);
        expect(dotNumber('recap')).toBeNull();
        expect(resolveStep('recap', ZERO)).toBe('recap');
        expect(previousStep('recap', full)).toBe('fact2News');
        expect(previousStep('recap', { ...full, facts: 1 })).toBe('fact2');
        expect(previousStep('sources', full)).toBe('recap');
        expect(firstUnmetStep({ country: 'NL', follows: 1, facts: 1, sources: 0 })).toBe('sources');
    });

    it('Back from the facts message with one follow lands on the empty second follow', () => {
        expect(previousStep('factsIntro', { ...ZERO, country: 'NL', follows: 1 })).toBe('follow2');
        expect(previousStep('factsIntro', full)).toBe('follow2News');
        expect(previousStep('meet', ZERO)).toBeNull();
    });
});

describe('the page order', () => {
    it('walks from Meet Mera to Notifications through every ask and news page', async () => {
        await saveOnboardingCountry('NL');
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        await followOnboardingStory({ label: 'Dutch housing', searchText: 'Dutch housing' });
        await addFact('I work as a nurse');
        await addFact('I cycle to work');
        await setSetting('onboarding_step', 'meet');
        await open();
        await fireEvent.press(await screen.findByTestId('stub-start'));
        await screen.findByTestId('onboarding-news-world');
        expect(continueState()).toEqual({ disabled: false });
        const to = async (id: string) => {
            await fireEvent.press(screen.getByTestId('onboarding-continue'));
            await screen.findByTestId(id);
        };
        await to('onboarding-step-country');
        await to('onboarding-news-country');
        // No success line here: "Mera knows where you live" read as creepy (owner).
        expect(screen.getByTestId('stub-moment').props.children).toBe('');
        await to('onboarding-follow-intro');
        await fireEvent.press(screen.getByTestId('onboarding-follow-intro-continue'));
        await screen.findByTestId('onboarding-step-follow1');
        await to('onboarding-news-follow1');
        expect(screen.getByTestId('stub-moment').props.children).toBe("Amazing, you followed your first story!");
        await to('onboarding-step-follow2');
        await to('onboarding-news-follow2');
        expect(screen.getByTestId('stub-moment').props.children).toBe('Amazing, you followed your second story!');
        await to('onboarding-facts-intro');
        await fireEvent.press(screen.getByTestId('onboarding-facts-intro-continue'));
        await screen.findByTestId('onboarding-step-fact1');
        await to('onboarding-news-fact1');
        expect(screen.getByTestId('stub-moment').props.children).toBe('Amazing, you added your first fact!');
        await to('onboarding-step-fact2');
        await to('onboarding-news-fact2');
        expect(screen.getByTestId('stub-moment').props.children).toBe('Amazing, you added your second fact!');
        await to('onboarding-recap');
        expect(screen.getByTestId('onboarding-recap-line').props.children).toContain('You followed 2 stories and added 2 facts.');
        expect(screen.queryByTestId('onboarding-step-dots')).toBeNull();
        await fireEvent.press(screen.getByTestId('onboarding-recap-continue'));
        await screen.findByTestId('onboarding-step-sources');
        // The floating Continue throws a shadow; Notifications' wide one is full width with none.
        expect(StyleSheet.flatten(screen.getByTestId('onboarding-continue').props.style)).toMatchObject({ shadowOpacity: 0.35 });
        await to('stub-finish');
        expect(StyleSheet.flatten(screen.getByTestId('onboarding-continue').props.style)).toMatchObject({ height: 54, borderRadius: 27, width: '100%' });
        expect(StyleSheet.flatten(screen.getByTestId('onboarding-continue').props.style).shadowOpacity).toBeUndefined();
        expect(screen.getByTestId('onboarding-continue')).toHaveTextContent('Finish');
        expect(await getSetting('onboarding_step')).toBe('notifications');
    }, 30000);

    it('the floating Continue is off until an ask step enables it', async () => {
        await setSetting('onboarding_step', 'country');
        await open();
        await screen.findByTestId('onboarding-step-country');
        expect(continueState()).toEqual({ disabled: true });
        await act(async () => {
            await saveOnboardingCountry('NL');
        });
        await waitFor(() => expect(continueState()).toEqual({ disabled: false }));
    });

    it('the world page has no success line', async () => {
        await setSetting('onboarding_step', 'world');
        await open();
        await screen.findByTestId('onboarding-news-world');
        expect(screen.getByTestId('stub-moment').props.children).toBe('');
    });

    it('the dots read 7 pages', async () => {
        await setSetting('onboarding_step', 'sources');
        await open();
        await screen.findByTestId('onboarding-step-sources');
        expect(screen.getByTestId('onboarding-step-dots').props.accessibilityLabel).toBe('Step 7 of 7');
    });
});

describe('skip', () => {
    it('follow2 leads to the facts message, fact2 to Sources, Sources to Notifications; other pages have none', async () => {
        await saveOnboardingCountry('NL');
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        await setSetting('onboarding_step', 'follow1');
        const first = await open();
        await screen.findByTestId('onboarding-step-follow1');
        expect(screen.queryByTestId('onboarding-skip')).toBeNull();
        first.unmount();

        await setSetting('onboarding_step', 'follow2');
        const second = await open();
        await screen.findByTestId('onboarding-step-follow2');
        await fireEvent.press(screen.getByTestId('onboarding-skip'));
        await screen.findByTestId('onboarding-facts-intro');
        second.unmount();

        await addFact('I work as a nurse');
        await setSetting('onboarding_step', 'fact2');
        await open();
        await screen.findByTestId('onboarding-step-fact2');
        await fireEvent.press(screen.getByTestId('onboarding-skip'));
        await screen.findByTestId('onboarding-recap');
        await fireEvent.press(screen.getByTestId('onboarding-recap-continue'));
        await screen.findByTestId('onboarding-step-sources');
        await fireEvent.press(screen.getByTestId('onboarding-skip'));
        await screen.findByTestId('stub-finish');
    });
});

describe('resume', () => {
    it('a fresh reader opens on Meet Mera, and the started row is written', async () => {
        await open();
        await screen.findByTestId('stub-start');
        expect(await getSetting('onboarding_done')).toBe('false');
    });

    it('Let’s start moves to the world page and stores it', async () => {
        await open();
        await fireEvent.press(await screen.findByTestId('stub-start'));
        await screen.findByTestId('onboarding-news-world');
        await waitFor(async () => expect(await getSetting('onboarding_step')).toBe('world'));
    });

    it('a stored recap resumes on the recap', async () => {
        await saveOnboardingCountry('NL');
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        await addFact('I work as a nurse');
        await setSetting('onboarding_step', 'recap');
        await open();
        await screen.findByTestId('onboarding-recap');
        expect(screen.getByTestId('onboarding-recap-line').props.children).toContain('You followed 1 story and added 1 fact.');
    });

    it('a stored ask page reopens, a stored news page with its answer reopens too', async () => {
        await saveOnboardingCountry('NL');
        await setSetting('onboarding_step', 'countryNews');
        await open();
        await screen.findByTestId('onboarding-news-country');
    });

    it('a stored news page whose answer is gone reopens its ask page', async () => {
        await setSetting('onboarding_step', 'follow1News');
        await open();
        await screen.findByTestId('onboarding-step-follow1');
    });

    it('an old round-2 id reads as none: a fact saved with no country opens the country page', async () => {
        await setSetting('onboarding_step', 'follow');
        await addFact('I work as a nurse');
        await open();
        await screen.findByTestId('onboarding-step-country');
    });

    it('an old id with the country and a follow saved opens the facts message', async () => {
        await saveOnboardingCountry('NL');
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        await setSetting('onboarding_step', 'sourcesIntro');
        await open();
        await screen.findByTestId('onboarding-facts-intro');
    });
});

describe('back', () => {
    it('goes one page back, skips a news page whose answer is gone, and does nothing on Meet Mera', async () => {
        await saveOnboardingCountry('NL');
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        await setSetting('onboarding_step', 'factsIntro');
        await open();
        await screen.findByTestId('onboarding-facts-intro');

        // One follow only: the second follow's news page has no answer, so Back lands on its blank.
        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-step-follow2');
        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-news-follow1');
        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-step-follow1');
        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-follow-intro');
        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-news-country');
        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-step-country');
        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-news-world');

        await pressBack();
        await screen.findByTestId('stub-start');
        await pressBack();
        expect(screen.getByTestId('stub-start')).toBeTruthy();
    });
});

describe('back from the recap', () => {
    const fromRecap = async (facts: string[]) => {
        await saveOnboardingCountry('NL');
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        for (const f of facts) await addFact(f);
        await setSetting('onboarding_step', 'recap');
        await open();
        await screen.findByTestId('onboarding-recap');
        await fireEvent.press(screen.getByTestId('onboarding-back'));
    };

    it('lands on the second fact page with two facts', async () => {
        await fromRecap(['I work as a nurse', 'I cycle to work']);
        await screen.findByTestId('onboarding-news-fact2');
    });

    it('lands on the second fact blank with one', async () => {
        await fromRecap(['I work as a nurse']);
        await screen.findByTestId('onboarding-step-fact2');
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
