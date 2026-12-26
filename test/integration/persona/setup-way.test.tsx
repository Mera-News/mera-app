// The end of setup with the real facts page: home, its topics and news, one fact of the reader's own, About
// you, Back, the reminder and the ending. The database, the fact writers and the flow are real; the model,
// the topic run, the reminder's page and the About you picture are faked.
import React from 'react';
import { BackHandler } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import OnboardingFlow, { TAP_LOCK_MS } from '@/components/custom/onboarding/OnboardingFlow';
import { AccountService } from '@/lib/account-service';
import { getFacts } from '@/lib/database/services/fact-service';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { completeTopicGeneration } from '@/lib/database/services/topic-generation-status-service';
import * as notificationService from '@/lib/notification-service';
import { saveOnboardingCountry } from '@/lib/onboarding-data/answers';
import { countryFactStatement } from '@/lib/onboarding-data/progress';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { initI18nEn } from '@/test/helpers';
import { settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
jest.mock('react-native/Libraries/Modal/Modal', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/auth/LaunchLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-router', () => {
    const Link = ({ children }: { children: React.ReactElement }) => children;
    Link.AppleZoom = ({ children }: { children: React.ReactElement }) => children;
    return {
        ...jest.requireActual('expo-router/react-navigation'),
        Link,
        router: { push: jest.fn(), back: jest.fn(), canGoBack: () => false },
        useRouter: () => ({ push: jest.fn() }),
        usePathname: () => '/',
        useIsFocused: () => true,
        useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(() => cb(), [cb]),
    };
});
jest.mock('@/components/custom/TranslatableDynamic', () => {
    const { Text } = require('react-native');
    return { __esModule: true, default: ({ text }: { text: string }) => <Text>{text}</Text> };
});
jest.mock('@/lib/onboarding-data/background', () => ({
    startOnboardingBackgroundWork: jest.fn(),
    kickOnboardingFeedSync: jest.fn(),
    releaseCountryRowAfterSweep: jest.fn(async () => undefined),
}));
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    warmOnboardingModels: jest.fn(),
    warmWorldStories: jest.fn(),
    cleanFact: async () => [{ statement: 'Zebra keeps bees', same: true, skillId: 'topics/hobby' }],
    useOnboardingModelReach: () => 'cloud',
}));
jest.mock('@/lib/chat-tools/tool-handlers', () => ({ ...jest.requireActual('@/lib/chat-tools/tool-handlers'), triggerTopicGeneration: jest.fn() }));
jest.mock('@/lib/database/services/geo-derivation-service', () => ({
    ...jest.requireActual('@/lib/database/services/geo-derivation-service'),
    runGeoDerivationSweep: jest.fn(async () => undefined),
}));
jest.mock('@/components/custom/onboarding/steps/NotificationsStep', () => ({
    __esModule: true,
    default: ({ onFinish }: { onFinish: (h: number[]) => void }) => {
        const { useContinue: register } = jest.requireActual('@/components/custom/onboarding/flow/continue');
        const { Text: T } = jest.requireActual('react-native');
        register({ enabled: true, onPress: () => onFinish([8]) });
        return <T testID="page-notifications">hours</T>;
    },
}));
jest.mock('@/components/custom/onboarding/parts/ProfilePagePicture', () => ({ __esModule: true, default: () => null }));

const find = (id: string) => screen.findByTestId(id, { includeHiddenElements: true }, { timeout: 10_000 });
const next = async () => {
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, TAP_LOCK_MS + 20)));
    const button = await screen.findByTestId('onboarding-continue', undefined, { timeout: 10_000 });
    await act(async () => void fireEvent.press(button));
};
const topicsLand = async (statement: string) => {
    await waitFor(async () => expect((await getFacts()).map((f) => f.statement)).toContain(statement), { timeout: 10_000 });
    const { id } = (await getFacts()).find((f) => f.statement === statement)!;
    await act(async () => void (await completeTopicGeneration(id, ['dikes', 'cycling'])));
};

let phoneBack: () => void = () => undefined;

jest.setTimeout(90_000);
beforeAll(initI18nEn);

it('home with its topics and news, one own fact, About you, Back, the reminder and the ending', async () => {
    jest.spyOn(AccountService, 'advanceOnboardingStage').mockResolvedValue(undefined as never);
    jest.spyOn(AccountService, 'updateNotificationPreferences').mockResolvedValue(undefined as never);
    jest.spyOn(notificationService, 'ensurePushTokenRegistered').mockResolvedValue(undefined as never);
    useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: true });
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
        phoneBack = () => void handler({} as never);
        return { remove: () => undefined };
    });
    await saveOnboardingCountry('NL');
    await setSetting('onboarding_step', 'facts');
    const onComplete = jest.fn();
    await render(
        <GestureHandlerRootView>
            <OnboardingFlow userId="user-1" onComplete={onComplete} />
        </GestureHandlerRootView>,
    );

    const home = countryFactStatement('NL')!;
    // The answer on the first page was for news: the home is asked here, that country offered first.
    expect(await getFacts()).toEqual([]);
    // Its list hangs under the question, so the question is laid out first.
    await fireEvent(await find('onboarding-home-question'), 'layout', { nativeEvent: { layout: { x: 20, y: 0, width: 300, height: 100 } } });
    const offer = await find('onboarding-home-NL');
    await act(async () => void fireEvent.press(offer));
    await topicsLand(home);
    await find('chat-topics-card');
    await next();
    await find('setup-facts-news');
    await next();
    const field = await find('setup-facts-field-input');
    await fireEvent.changeText(field, 'zebra keeps bees');
    await act(async () => void fireEvent(field, 'submitEditing'));
    await topicsLand('Zebra keeps bees');
    await find('chat-topics-card');
    await next();
    await find('setup-facts-news');
    await next();

    await find('setup-tab-arrow-feed');
    // About you has no top bar: the phone's Back returns to the facts, on the newest one's news.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, TAP_LOCK_MS + 20)));
    await act(async () => void phoneBack());
    await find('setup-facts-news');
    await next();
    await find('setup-tab-arrow-feed');
    await next();
    await find('page-notifications');
    await next();
    await find('onboarding-ending');
    await next();
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect((await getFacts()).map((f) => f.statement).sort()).toEqual([home, 'Zebra keeps bees'].sort());
    expect(await getSetting('onboarding_facts')).toBeNull();

    await cleanup();
    await act(async () => {});
    await settleWrites();
});
