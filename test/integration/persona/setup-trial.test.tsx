// Setup's Mera AI page with its switch: what it says to each reader, what the switch and Continue do, and
// its two layouts. Real: the page, the switch, the stores and the reader's saved choice. Faked: the trial
// start and the offer read. The live count is the host's.
import React from 'react';
import * as ReactNative from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';

import TrialStep, { type TrialStepProps } from '@/components/custom/onboarding/steps/TrialStep';
import { getSetting } from '@/lib/database/services/setting-service';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { PAYWALL_ROUTE } from '@/lib/subscription/mera-ai-navigation';
import { startTrial, useServerTrialOffer } from '@/lib/subscription/trial';
import { MERA_AI_OFF_KEY, resetMeraAi } from '@/lib/subscription/use-mera-ai';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/subscription/trial', () => ({
    ...jest.requireActual('@/lib/subscription/trial'),
    startTrial: jest.fn(),
    useServerTrialOffer: jest.fn(),
}));

const start = jest.mocked(startTrial);
const offerRead = jest.mocked(useServerTrialOffer);
const onBack = jest.fn();
const onDone = jest.fn();
const onStarted = jest.fn();
const props: TrialStepProps = { articleCount: 152843, onBack, onDone, tapped: () => true, onStarted };
const show = (more: Partial<TrialStepProps> = {}) => render(<TrialStep {...props} {...more} />);
const press = async (id: string) => act(async () => void fireEvent.press(screen.getByTestId(id)));
const tree = (id: string) => screen.getByTestId(id, { includeHiddenElements: true });
const words = (text: string) => screen.queryByText(text, { includeHiddenElements: true });
const window = ReactNative.Dimensions.get('window');
const tall = (height: number) => ReactNative.Dimensions.set({ window: { width: 402, height, scale: 3, fontScale: 1 } });

const SWITCH = 'setup-trial-switch';
const UNUSED = 'You have 30 free days. They start when you turn it on.';
const NEEDS_PLAN = 'Turning it on needs a plan.';
const ends = new Date(Date.now() + 30 * 86_400_000);
const FREE_UNTIL = `Free until ${new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long' }).format(ends)}`;
const freeDays = { serverTier: 'individual', serverPaid: false, trialEndsAt: ends.toISOString() };
const onOffer = { serverTier: 'free', trialOffer: { eligible: true, days: 30, endsAt: null } };
const spent = { serverTier: 'free', trialOffer: { eligible: false, days: 30, endsAt: null } };
const plan = { serverTier: 'individual', serverPaid: true };

const sw = () => screen.getByTestId(SWITCH);
const state = () => sw().props.accessibilityState;
const line = () => screen.queryByTestId(`${SWITCH}-line`);
const off = () => useSubscriptionStore.getState().aiOff;
const set = (s: Partial<ReturnType<typeof useSubscriptionStore.getState>>) => useSubscriptionStore.setState(s);

let announce: jest.SpyInstance;
let trigger: jest.SpyInstance;

beforeAll(() => initI18nEn());
beforeEach(() => {
    start.mockReset();
    offerRead.mockImplementation(() => useSubscriptionStore((s) => s.trialOffer));
    tall(874);
    useSubscriptionStore.getState().reset();
    resetMeraAi();
    set(onOffer);
    announce = jest.spyOn(ReactNative.AccessibilityInfo, 'announceForAccessibility');
    trigger = jest.spyOn(AppScheduler, 'trigger').mockResolvedValue('busy' as never);
});
afterEach(() => {
    announce.mockRestore();
    trigger.mockRestore();
    resetMeraAi();
});
afterAll(() => ReactNative.Dimensions.set({ window }));

it('shows the title, the live count, the two rows, the switch and Continue, and nothing of the old offer', async () => {
    await show();
    expect(screen.getByRole('header').props.children).toBe('Save even more time');
    expect(words("with Mera's most powerful feature")).toBeTruthy();
    expect(screen.getByTestId('setup-trial-count').props.children).toBe('152,843');
    for (const id of ['setup-trial-published', 'setup-trial-row-news', 'setup-trial-row-ai', SWITCH, 'setup-trial-continue']) expect(screen.getByTestId(id)).toBeTruthy();
    for (const id of ['setup-trial-try', 'setup-trial-plan', 'setup-trial-profile', 'setup-leave']) expect(screen.queryByTestId(id)).toBeNull();
    for (const text of ['Continue without Mera AI', 'No card needed for the trial.', 'Mera AI is on']) expect(words(text)).toBeNull();
    expect(words('Continue')).toBeTruthy();
    expect(tree('setup-light')).toHaveStyle({ height: 120 });
});

it.each([null, 0])('says no number when the count is %s', async (articleCount) => {
    await show({ articleCount });
    expect(screen.queryByTestId('setup-trial-count')).toBeNull();
    expect(screen.getByText('Articles published worldwide today')).toBeTruthy();
});

it.each([
    ['free days not used', onOffer, false, UNUSED],
    ['no free days left', spent, false, NEEDS_PLAN],
    ['no offer at all', { serverTier: 'free', trialOffer: null }, false, NEEDS_PLAN],
    ['free days running', freeDays, true, FREE_UNTIL],
    ['a plan', plan, true, null],
    ['switched off with free days running', { ...freeDays, aiOff: true }, false, FREE_UNTIL],
    ['switched off on a plan', { ...plan, aiOff: true }, false, null],
] as const)('%s: the switch is one control that says its state and line', async (_name, seed, checked, text) => {
    set(seed);
    await show();
    expect(sw().props.accessible).toBe(true);
    expect(sw().props.accessibilityRole).toBe('switch');
    expect(state()).toMatchObject({ checked, disabled: false, busy: false });
    expect(sw().props.accessibilityLabel).toBe(text ? `Mera AI, ${text}` : 'Mera AI');
    if (text) expect(line()).toHaveTextContent(text);
    else expect(line()).toBeNull();
});

it.each([
    ['the plan', { serverTier: null }, false],
    ['the offer', { serverTier: 'free' }, true],
] as const)('while %s is unread the switch is off limits, has no line and Continue works', async (_name, seed, offerOut) => {
    set({ trialOffer: null, ...seed });
    if (offerOut) offerRead.mockReturnValue(undefined);
    await show();
    expect(state()).toMatchObject({ checked: false, disabled: true });
    expect(line()).toBeNull();
    await press('setup-trial-continue');
    expect(onDone).toHaveBeenCalledTimes(1);
});

it('turning it on starts the free days once, stays on the page and tells the host', async () => {
    let done!: (r: 'started') => void;
    start.mockReturnValue(new Promise((resolve) => (done = resolve)));
    await show();
    await press(SWITCH);
    await press(SWITCH);
    expect(start).toHaveBeenCalledTimes(1);
    expect(state()).toMatchObject({ checked: true, busy: true });
    expect(tree(`${SWITCH}-spinner`)).toBeTruthy();
    expect(line()).toHaveTextContent(UNUSED);
    expect(screen.getByTestId('setup-trial-continue').props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    await act(async () => {
        set(freeDays);
        done('started');
    });
    expect(state()).toMatchObject({ checked: true, busy: false });
    expect(screen.queryByTestId(`${SWITCH}-spinner`, { includeHiddenElements: true })).toBeNull();
    expect(line()).toHaveTextContent(FREE_UNTIL);
    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
});

it.each([
    ['failed', 'Something went wrong. Try again.'],
    ['offline', "No connection. Try again when you're back online."],
    ['used', NEEDS_PLAN],
] as const)('a start that answers %s leaves it off, says so and reads it out', async (result, text) => {
    start.mockResolvedValue(result);
    await show();
    await press(SWITCH);
    expect(state()).toMatchObject({ checked: false, busy: false });
    expect(line()).toHaveTextContent(text);
    expect(line()!.props.accessibilityLiveRegion).toBe('polite');
    expect(announce).toHaveBeenCalledWith(text);
    expect(onStarted).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
});

it('tells the host when a start that ran out of time succeeds, and stays', async () => {
    start.mockResolvedValue('offline');
    await show();
    await press(SWITCH);
    await act(async () => set(freeDays));
    expect(state()).toMatchObject({ checked: true });
    expect(line()).toHaveTextContent(FREE_UNTIL);
    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
});

it('with no free days left turning it on opens the plans and it stays off', async () => {
    set(spent);
    await show();
    await press(SWITCH);
    expect(router.push).toHaveBeenCalledWith(PAYWALL_ROUTE);
    expect(state()).toMatchObject({ checked: false, busy: false });
    expect(start).not.toHaveBeenCalled();
});

it('turning it off and on again keeps the choice on the phone', async () => {
    set(plan);
    await show();
    await press(SWITCH);
    await waitFor(async () => expect(await getSetting(MERA_AI_OFF_KEY)).toBe('1'));
    expect(state()).toMatchObject({ checked: false });
    await press(SWITCH);
    await waitFor(async () => expect(await getSetting(MERA_AI_OFF_KEY)).toBeNull());
    expect(state()).toMatchObject({ checked: true });
    expect(start).not.toHaveBeenCalled();
});

it('Continue with the switch off saves it as the choice', async () => {
    await show();
    await press('setup-trial-continue');
    expect(onDone).toHaveBeenCalledTimes(1);
    await waitFor(async () => expect(await getSetting(MERA_AI_OFF_KEY)).toBe('1'));
    expect(start).not.toHaveBeenCalled();
});

it('Continue with the switch on saves nothing', async () => {
    set(plan);
    await show();
    await press('setup-trial-continue');
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(off()).toBe(false);
});

it('a second tap while the page changes does nothing', async () => {
    await show({ tapped: () => false });
    await press('setup-trial-continue');
    expect(onDone).not.toHaveBeenCalled();
    expect(off()).toBe(false);
});

it('a run that can be left has a close button beside Back', async () => {
    const onLeave = jest.fn();
    await show({ onLeave });
    expect(screen.getByLabelText('Close setup')).toBeTruthy();
    await press('setup-leave');
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
});

it('pills sit on the reading side in a layout that is already right to left', async () => {
    const was = ReactNative.I18nManager.isRTL;
    ReactNative.I18nManager.isRTL = true;
    useAppLanguageStore.setState({ appLanguage: 'ar' });
    await show();
    expect(tree('setup-trial-pill-news')).toHaveStyle({ alignSelf: 'flex-start' });
    expect(tree(`${SWITCH}-row`)).toHaveStyle({ flexDirection: 'row' });
    ReactNative.I18nManager.isRTL = was;
    useAppLanguageStore.setState({ appLanguage: 'en' });
});

it('the switch mirrors itself before the layout has turned right to left', async () => {
    useAppLanguageStore.setState({ appLanguage: 'ar' });
    await show();
    expect(tree(`${SWITCH}-row`)).toHaveStyle({ flexDirection: 'row-reverse' });
    expect(line()).toHaveStyle({ textAlign: 'right', writingDirection: 'rtl' });
    useAppLanguageStore.setState({ appLanguage: 'en' });
});

it('takes the small layout under 800 pt', async () => {
    tall(740);
    await show();
    expect(tree('setup-light')).toHaveStyle({ height: 82 });
});

const overflow = async () => {
    const scroll = screen.getByTestId('onboarding-trial');
    await fireEvent(scroll, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 500 } } });
    await fireEvent(scroll, 'contentSizeChange', 390, 900);
};

it('with more than a screen of text the light shrinks and the switch and Continue stay outside the scroll', async () => {
    await show();
    const scroll = screen.getByTestId('onboarding-trial');
    for (const id of [SWITCH, 'setup-trial-continue', 'onboarding-back']) {
        expect(within(scroll).queryByTestId(id)).toBeNull();
        expect(screen.getByTestId(id)).toBeTruthy();
    }
    await overflow();
    expect(tree('setup-light')).toHaveStyle({ height: 82 });
});

it('the line after a failed start does not switch the page to its small layout', async () => {
    start.mockResolvedValue('failed');
    await show();
    await press(SWITCH);
    await overflow();
    expect(tree('setup-light')).toHaveStyle({ height: 120 });
});

it('a screen reader gets each figure and its line as one stop, and no picture', async () => {
    await show();
    for (const id of ['setup-trial-figure', 'setup-trial-row-news', 'setup-trial-row-ai']) expect(tree(id).props.accessible).toBe(true);
    for (const id of ['setup-light', 'setup-trial-news', 'setup-trial-ai']) {
        expect(tree(id).props.accessibilityElementsHidden).toBe(true);
        expect(tree(id).props.importantForAccessibility).toBe('no-hide-descendants');
    }
});
