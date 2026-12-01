// The onboarding flow at its seam: the real flow, the real step row and counts on the in-memory
// database, the server faked at the network edge. The steps themselves are stand-ins here (each has
// its own test); this file covers what the flow owns: resume, minimums, Back and the finish.
import React from 'react';
import { BackHandler, Keyboard } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { canAdvance, firstUnmetStep, stillNeeded } from '@/components/custom/onboarding/flow/onboarding-step';
import OnboardingFlow from '@/components/custom/onboarding/OnboardingFlow';
import { AccountService } from '@/lib/account-service';
import { addFact } from '@/lib/database/services/fact-service';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { observeActive as observeActiveStories } from '@/lib/database/services/tracked-story-service';
import { followOnboardingStory, saveOnboardingCountry } from '@/lib/onboarding-data/answers';
import { firstValueFrom } from 'rxjs';
import { OnboardingStage } from '@/lib/generated/graphql-types';
import * as notificationService from '@/lib/notification-service';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn, mockGql, server } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
// The Sources step mounts the kit's help card (a Modal) for an inherited star.
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('@/lib/onboarding-data/background', () => ({
    startOnboardingBackgroundWork: jest.fn(),
    kickOnboardingFeedSync: jest.fn(),
    releaseCountryRowAfterSweep: jest.fn(async () => undefined),
}));
// Stand-in steps: a button for what each step hands back to the flow.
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
        const { Pressable: P, Text: T } = jest.requireActual('react-native');
        return (
            <P testID="stub-finish" onPress={() => onFinish([8, 18])}>
                <T>finish</T>
            </P>
        );
    },
}));

const ZERO = { country: null, follows: 0, facts: 0, sources: 0 };

type BackListener = Parameters<typeof BackHandler.addEventListener>[1];
let backHandlers: BackListener[] = [];
const pressBack = () => act(() => void backHandlers[backHandlers.length - 1]?.({} as never));

beforeAll(initI18nEn);
beforeEach(() => {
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

describe('the step rules', () => {
    it('country needs a country, follow and facts need three, the rest need nothing', () => {
        expect(canAdvance('country', ZERO)).toBe(false);
        expect(canAdvance('country', { ...ZERO, country: 'NL' })).toBe(true);
        expect(stillNeeded('follow', { ...ZERO, follows: 1 })).toBe(2);
        expect(canAdvance('facts', { ...ZERO, facts: 3 })).toBe(true);
        expect(canAdvance('sources', ZERO)).toBe(true);
        expect(canAdvance('notifications', ZERO)).toBe(true);
    });

    it('with no row: Meet Mera when nothing is saved, else the first unmet minimum, else Sources', () => {
        expect(firstUnmetStep(ZERO)).toBe('meet');
        expect(firstUnmetStep({ ...ZERO, facts: 1 })).toBe('country');
        expect(firstUnmetStep({ ...ZERO, country: 'NL' })).toBe('followIntro');
        expect(firstUnmetStep({ ...ZERO, country: 'NL', follows: 1 })).toBe('follow');
        expect(firstUnmetStep({ ...ZERO, country: 'NL', follows: 3, facts: 2 })).toBe('facts');
        expect(firstUnmetStep({ ...ZERO, country: 'NL', follows: 3 })).toBe('factsIntro');
        expect(firstUnmetStep({ country: 'NL', follows: 3, facts: 3, sources: 0 })).toBe('sources');
    });
});

describe('resume', () => {
    it('a fresh reader opens on Meet Mera, and the started row is written', async () => {
        await open();
        await screen.findByTestId('stub-start');
        expect(await getSetting('onboarding_done')).toBe('false');
    });

    it('Let’s start moves to the country step and stores it', async () => {
        await open();
        await fireEvent.press(await screen.findByTestId('stub-start'));
        await screen.findByTestId('onboarding-step-country');
        await waitFor(async () => expect(await getSetting('onboarding_step')).toBe('country'));
    });

    it('picking a country on the real step moves on to the follow message by itself', async () => {
        await setSetting('onboarding_step', 'country');
        await open();
        await screen.findByTestId('onboarding-step-country');
        await fireEvent.changeText(screen.getByTestId('onboarding-country-field-input'), 'Netherlands');
        await fireEvent.press(await screen.findByTestId('onboarding-country-NL'));
        await screen.findByTestId('onboarding-follow-intro', undefined, { timeout: 4000 });
    });

    it('a stored step reopens that step', async () => {
        await setSetting('onboarding_step', 'facts');
        await open();
        await screen.findByTestId('onboarding-step-facts');
        expect(screen.getByTestId('onboarding-counter').props.children).toBe('0/3');
    });

    it('a row this build does not know reads as none (a fact saved, no country: the country step)', async () => {
        await setSetting('onboarding_step', 'chat');
        await addFact('I work as a nurse');
        await open();
        await screen.findByTestId('onboarding-step-country');
    });
});

describe('minimums and the top bar', () => {
    it('Facts: Next stays off until the third fact, then leads to Sources, whose Skip leads on', async () => {
        await setSetting('onboarding_step', 'facts');
        await addFact('I work as a nurse');
        await open();
        await screen.findByTestId('onboarding-step-facts');
        expect(screen.getByTestId('onboarding-next').props.accessibilityState).toEqual({ disabled: true });
        expect(screen.getByTestId('onboarding-next').props.accessibilityHint).toBe('Add 2 more to continue');

        await act(async () => {
            await addFact('I cycle to work');
            await addFact('I have two kids');
        });
        await waitFor(() => expect(screen.getByTestId('onboarding-counter').props.children).toBe('3/3'));
        expect(screen.getByTestId('onboarding-next').props.accessibilityState).toEqual({ disabled: false });

        await fireEvent.press(screen.getByTestId('onboarding-next'));
        await fireEvent.press(await screen.findByTestId('onboarding-sources-intro-continue'));
        await screen.findByTestId('onboarding-step-sources');
        await fireEvent.press(screen.getByTestId('onboarding-skip'));
        await screen.findByTestId('stub-finish');
    });
});

describe('the follow message', () => {
    it('shows the line and Continue at once, with no typing', async () => {
        await setSetting('onboarding_step', 'followIntro');
        await open();
        const line = await screen.findByTestId('onboarding-follow-intro-line');
        expect(line.props.children).toBe("Follow a story and I'll gather every new article on it for you to read.");
        await fireEvent.press(screen.getByTestId('onboarding-follow-intro-continue'));
        await screen.findByTestId('onboarding-step-follow');
    });

    it('Continue leads to Follow, which is question 2 of 5', async () => {
        await setSetting('onboarding_step', 'followIntro');
        await open();
        await fireEvent.press(await screen.findByTestId('onboarding-follow-intro-continue'));
        await screen.findByTestId('onboarding-step-follow');
        expect(screen.getByTestId('onboarding-step-dots').props.accessibilityLabel).toBe('Step 2 of 5');
        await waitFor(async () => expect(await getSetting('onboarding_step')).toBe('follow'));
    });
});

describe('the facts and where-the-news-lives messages', () => {
    it('the facts message sits before Facts, with Back to Follow and Continue to Facts', async () => {
        await setSetting('onboarding_step', 'factsIntro');
        await open();
        const line = await screen.findByTestId('onboarding-facts-intro-line');
        expect(line.props.children).toBe("Tell me a little about your life, and I'll find the news that affects it.");
        await fireEvent.press(screen.getByTestId('onboarding-facts-intro-continue'));
        await screen.findByTestId('onboarding-step-facts');
        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-facts-intro');
        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-step-follow');
    });

    it('the news-lives message sits before Sources, and Sources has no news area', async () => {
        await setSetting('onboarding_step', 'sourcesIntro');
        await open();
        const line = await screen.findByTestId('onboarding-sources-intro-line');
        expect(line.props.children).toBe("You'll find all of this in your Feed. Mera keeps reading and adds what matters to you as it happens.");
        await fireEvent.press(screen.getByTestId('onboarding-sources-intro-continue'));
        await screen.findByTestId('onboarding-step-sources');
        expect(screen.queryByTestId('onboarding-news')).toBeNull();
    });
});

describe('Next while locked', () => {
    it('stays pressable and shows the step’s toast', async () => {
        const info = jest.spyOn(toastManager, 'showInfo').mockImplementation(() => undefined);
        await setSetting('onboarding_step', 'facts');
        await open();
        await screen.findByTestId('onboarding-step-facts');
        // Hidden from screen readers, which reach the disabled button and its hint instead.
        expect(screen.queryByTestId('onboarding-next-locked')).toBeNull();
        expect(screen.getByTestId('onboarding-next').props.accessibilityState).toMatchObject({ disabled: true });
        await fireEvent.press(screen.getByTestId('onboarding-next-locked', { includeHiddenElements: true }));
        expect(info).toHaveBeenCalledWith('Please add a few facts');
        expect(screen.getByTestId('onboarding-step-facts')).toBeTruthy();
    });
});

describe('winning moments', () => {
    it('the first fact shows its line, which goes after about 2 s; the third shows its line and moves on by itself', async () => {
        await setSetting('onboarding_step', 'facts');
        await open();
        await screen.findByTestId('onboarding-step-facts');
        expect(screen.queryByTestId('onboarding-moment')).toBeNull();

        await act(async () => {
            await addFact('I work as a nurse');
        });
        expect((await screen.findByTestId('onboarding-moment')).props.children).toBe('Amazing, you added your first fact!');
        await waitFor(() => expect(screen.queryByTestId('onboarding-moment')).toBeNull(), { timeout: 4000 });

        await act(async () => {
            await addFact('I cycle to work');
            await addFact('I have two kids');
        });
        expect((await screen.findByTestId('onboarding-moment')).props.children).toBe("That's 3. Mera's on it!");
        await screen.findByTestId('onboarding-sources-intro', undefined, { timeout: 4000 });
    });

    it('a place picked on the real facts step shows the first-fact line once it is saved', async () => {
        server.use(
            mockGql('PlaceSearch', {
                placeSearch: [
                    { __typename: 'Place', _id: 'p1', city: 'Utrecht', region: 'Utrecht', countryCode: 'NL', displayName: 'Utrecht, Utrecht', normalized: 'utrecht', population: 1, search_keys: [], latitude: null, longitude: null },
                ],
            }),
        );
        await saveOnboardingCountry('NL');
        await setSetting('onboarding_step', 'facts');
        await open();
        await screen.findByTestId('onboarding-facts-place');
        await fireEvent.changeText(screen.getByTestId('onboarding-place-input'), 'Utr');
        await fireEvent.press(await screen.findByTestId('onboarding-place-place-p1'));
        await screen.findByTestId('onboarding-facts-topics', undefined, { timeout: 4000 });
        expect((await screen.findByTestId('onboarding-moment')).props.children).toBe('Amazing, you added your first fact!');
    }, 20000);

    it('the first follow shows its line', async () => {
        await setSetting('onboarding_step', 'follow');
        await open();
        await screen.findByTestId('onboarding-step-follow');
        await act(async () => {
            await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        });
        expect((await screen.findByTestId('onboarding-moment')).props.children).toBe('Amazing, you\'re following your first story!');
    });
});

describe('layout', () => {
    it('only the news scrolls: the question sits outside the news scroll view', async () => {
        await setSetting('onboarding_step', 'facts');
        await open();
        const question = await screen.findByTestId('onboarding-step-facts');
        const newsScroll = screen.getByTestId('onboarding-news-scroll');
        expect(within(newsScroll).queryByTestId('onboarding-step-facts')).toBeNull();
        expect(within(question).queryByTestId('onboarding-news')).toBeNull();
        expect(within(newsScroll).getByTestId('onboarding-news')).toBeTruthy();
    });

    it('with the keyboard up the news stays, in the height above the keyboard', async () => {
        const shows: ((e: { endCoordinates: { height: number } }) => void)[] = [];
        const real = Keyboard.addListener.bind(Keyboard);
        jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, handler: never) => {
            if (event === 'keyboardWillShow' || event === 'keyboardDidShow') shows.push(handler);
            return real(event as never, handler);
        }) as never);
        await setSetting('onboarding_step', 'facts');
        await open();
        await screen.findByTestId('onboarding-step-facts');
        await act(() => shows.forEach((h) => h({ endCoordinates: { height: 300 } })));
        expect(screen.getByTestId('onboarding-news-scroll')).toBeTruthy();
        expect(screen.getByTestId('onboarding-screen').props.style).toEqual(expect.arrayContaining([expect.objectContaining({ paddingBottom: 300 })]));
    });
});

describe('a pick shows as its news group', () => {
    it('the × on a follow’s group stops following it', async () => {
        await followOnboardingStory({ label: 'Dutch elections', searchText: 'Dutch elections' });
        const [story] = await firstValueFrom(observeActiveStories());
        await setSetting('onboarding_step', 'follow');
        await open();
        const remove = await screen.findByLabelText('Stop following Dutch elections');
        await fireEvent.press(remove);
        await waitFor(async () => expect(await firstValueFrom(observeActiveStories())).toHaveLength(0));
        expect(story).toBeTruthy();
    });
});

describe('back', () => {
    it('goes one step back with answers kept, and does nothing on Meet Mera', async () => {
        await setSetting('onboarding_step', 'follow');
        await open();
        await screen.findByTestId('onboarding-step-follow');

        // Follow's message screen sits between Country and Follow, with no dot of its own.
        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-follow-intro');
        await fireEvent.press(screen.getByTestId('onboarding-back'));
        await screen.findByTestId('onboarding-step-country');

        await pressBack();
        await screen.findByTestId('stub-start');
        await pressBack();
        expect(screen.getByTestId('stub-start')).toBeTruthy();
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
