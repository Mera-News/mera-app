// Setup's Mera AI page on its own: what it says to each reader, what its buttons do, and its two layouts.
// Real: the page, the offer's start hook and the stores. Faked: the trial start itself. Who is offered the
// page, and the live count, are the host's.
import React from 'react';
import * as ReactNative from 'react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import TrialStep, { type TrialStepProps } from '@/components/custom/onboarding/steps/TrialStep';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { startTrial } from '@/lib/subscription/trial';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/subscription/trial', () => ({ ...jest.requireActual('@/lib/subscription/trial'), startTrial: jest.fn() }));

const start = jest.mocked(startTrial);
const onDone = jest.fn();
const onStarted = jest.fn();
const props: TrialStepProps = { offered: true, gone: false, articleCount: 152843, onBack: jest.fn(), onDone, tapped: () => true, onStarted };
const show = (more: Partial<TrialStepProps> = {}) => render(<TrialStep {...props} {...more} />);
const press = async (id: string) => act(async () => void fireEvent.press(screen.getByTestId(id)));
const tree = (id: string) => screen.getByTestId(id, { includeHiddenElements: true });
const words = (text: string) => screen.queryByText(text, { includeHiddenElements: true });
const window = ReactNative.Dimensions.get('window');
const tall = (height: number) => ReactNative.Dimensions.set({ window: { width: 402, height, scale: 3, fontScale: 1 } });

beforeAll(() => initI18nEn());
beforeEach(() => {
    start.mockReset();
    tall(874);
    useSubscriptionStore.setState({ serverTier: 'free', tier: null, serverPaid: null, trialOffer: null, trialEndsAt: null, trialUsedAt: null });
});
afterAll(() => ReactNative.Dimensions.set({ window }));

it('offers the trial with the live count, the second line under the title and no Optional mark', async () => {
    await show();
    expect(screen.getByRole('header').props.children).toBe('Save even more time');
    expect(words("with Mera's most powerful feature")).toBeTruthy();
    expect(screen.getByTestId('setup-trial-count').props.children).toBe('152,843');
    for (const id of ['setup-trial-published', 'setup-trial-row-news', 'setup-trial-row-ai', 'setup-trial-try', 'setup-trial-continue']) expect(screen.getByTestId(id)).toBeTruthy();
    expect(screen.queryByTestId('setup-trial-plan')).toBeNull();
    expect(words('Optional')).toBeNull();
    expect(tree('setup-light')).toHaveStyle({ height: 120 });
});

it.each([null, 0])('says no number when the count is %s', async (articleCount) => {
    await show({ articleCount });
    expect(screen.queryByTestId('setup-trial-count')).toBeNull();
    expect(screen.getByText('Articles published worldwide today')).toBeTruthy();
});

it('a reader with no trial is moved on at once', async () => {
    await show({ offered: false, gone: true });
    expect(onDone).toHaveBeenCalledTimes(1);
});

it('going on without it starts nothing', async () => {
    await show();
    await press('setup-trial-continue');
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();
});

it('a second tap while the page changes does nothing', async () => {
    await show({ tapped: () => false });
    await press('setup-trial-continue');
    expect(onDone).not.toHaveBeenCalled();
});

it('Try starts the trial once, notes it and goes on', async () => {
    let done!: (r: 'started') => void;
    start.mockReturnValue(new Promise((resolve) => (done = resolve)));
    await show();
    await press('setup-trial-try');
    await press('setup-trial-try');
    expect(start).toHaveBeenCalledTimes(1);
    await act(async () => done('started'));
    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
});

it('two taps on Try before the page redraws start and go on once', async () => {
    start.mockResolvedValue('started');
    await show();
    const press = screen.getByTestId('setup-trial-try').props.onClick;
    await act(async () => {
        press({ stopPropagation: () => undefined });
        press({ stopPropagation: () => undefined });
    });
    expect(start).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
});

it.each([
    ['offline', true],
    ['failed', true],
    ['used', false],
] as const)('a start that answers %s says so and stays', async (result, tryStays) => {
    start.mockResolvedValue(result);
    const view = await show();
    await press('setup-trial-try');
    // A used trial turns the offer off; the page must not leave under the reader's eyes.
    if (!tryStays) await view.rerender(<TrialStep {...props} offered={false} gone />);
    expect(screen.getByTestId('setup-trial-notice')).toBeTruthy();
    expect(screen.queryByTestId('setup-trial-try') !== null).toBe(tryStays);
    expect(onDone).not.toHaveBeenCalled();
});

it('goes on by itself when a start that ran out of time succeeds', async () => {
    start.mockResolvedValue('offline');
    await show();
    await press('setup-trial-try');
    await act(async () => useSubscriptionStore.setState({ serverTier: 'individual' }));
    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
});

it('after a started Try the button stays, greyed, for the moment the page is still up', async () => {
    start.mockImplementation(async () => {
        useSubscriptionStore.setState({ serverTier: 'individual' });
        return 'started';
    });
    const view = await show();
    await press('setup-trial-try');
    await view.rerender(<TrialStep {...props} offered={false} gone={false} />);
    expect(screen.getByTestId('setup-trial-try').props.accessibilityState).toMatchObject({ busy: true });
});

const expectPlanPage = () => {
    expect(screen.getByRole('header').props.children).toBe('Mera AI is on');
    for (const id of ['setup-trial-try', 'setup-trial-continue']) expect(screen.queryByTestId(id)).toBeNull();
    for (const text of ["with Mera's most powerful feature", 'No card needed for the trial.']) expect(words(text)).toBeNull();
};

it.each([
    ['individual', 'Mera News Individual'],
    ['professional', 'Mera News Professional'],
])('a reader on the %s plan sees its name and one button', async (tier, name) => {
    useSubscriptionStore.setState({ serverTier: tier, serverPaid: true });
    await show({ offered: false });
    expectPlanPage();
    expect(screen.getByTestId('setup-trial-plan')).toHaveTextContent(name);
    expect(words('Set up your profile')).toBeTruthy();
    await press('setup-trial-profile');
    expect(onDone).toHaveBeenCalledTimes(1);
});

it('a running trial shows its end date with the short month', async () => {
    useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: false, trialEndsAt: '2027-01-26T12:00:00.000Z' });
    await show({ offered: false });
    expectPlanPage();
    expect(screen.getByTestId('setup-trial-plan')).toHaveTextContent('Free trial ends on Jan 26');
    expect(screen.getByTestId('setup-trial-plan')).toHaveStyle({ flexShrink: 1 });
});

it('Mera AI with neither a plan nor a trial known names nothing', async () => {
    useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: false });
    await show({ offered: false });
    expectPlanPage();
    expect(screen.queryByTestId('setup-trial-plan')).toBeNull();
});

it('pills sit on the reading side in a layout that is already right to left', async () => {
    const was = ReactNative.I18nManager.isRTL;
    ReactNative.I18nManager.isRTL = true;
    useAppLanguageStore.setState({ appLanguage: 'ar' });
    await show();
    expect(tree('setup-trial-pill-news')).toHaveStyle({ alignSelf: 'flex-start' });
    ReactNative.I18nManager.isRTL = was;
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

it('with more than a screen of text the light shrinks and both buttons stay outside the scroll', async () => {
    await show();
    const scroll = screen.getByTestId('onboarding-trial');
    for (const id of ['setup-trial-try', 'setup-trial-continue', 'onboarding-back']) {
        expect(within(scroll).queryByTestId(id)).toBeNull();
        expect(screen.getByTestId(id)).toBeTruthy();
    }
    await overflow();
    expect(tree('setup-light')).toHaveStyle({ height: 82 });
});

it('the line after a failed Try does not switch the page to its small layout', async () => {
    start.mockResolvedValue('failed');
    await show();
    await press('setup-trial-try');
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
