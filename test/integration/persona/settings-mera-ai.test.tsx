// Settings: the Mera AI switch under the plan card. Real: the switch, the stores and the reader's saved
// choice. Faked: the offer read, the plan card and the other settings values.
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import AppPreferencesTab from '@/components/custom/config-mera/AppPreferencesTab';
import { getSetting } from '@/lib/database/services/setting-service';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { MERA_AI_OFF_KEY, resetMeraAi } from '@/lib/subscription/use-mera-ai';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/subscription/trial', () => ({
    ...jest.requireActual('@/lib/subscription/trial'),
    useServerTrialOffer: () => jest.requireActual('@/lib/stores/subscription-store').useSubscriptionStore((s: { trialOffer: unknown }) => s.trialOffer),
}));
jest.mock('@/components/custom/config-mera/SettingsUsageCard', () => {
    const { View } = require('react-native');
    return function PlanCard() {
        return <View testID="plan-card" />;
    };
});
jest.mock('@/components/custom/config-mera/useAppPreferences', () => ({
    useAppPreferences: () => ({ appLanguage: 'en', processingMode: 'Cloud', textStep: 0, backupOn: false, refreshOnFocus: () => undefined }),
}));

const SWITCH = 'settings-mera-ai';
const ends = new Date(Date.now() + 30 * 86_400_000);
const FREE_UNTIL = `Free until ${new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long' }).format(ends)}`;
const sw = () => screen.getByTestId(SWITCH);
const press = async () => act(async () => void fireEvent.press(sw()));

let trigger: jest.SpyInstance;

beforeAll(initI18nEn);
beforeEach(() => {
    useSubscriptionStore.getState().reset();
    resetMeraAi();
    trigger = jest.spyOn(AppScheduler, 'trigger').mockResolvedValue('busy' as never);
});
afterEach(() => {
    trigger.mockRestore();
    resetMeraAi();
});

it('sits between the plan card and General', async () => {
    await render(<AppPreferencesTab />);
    const ids = screen.getAllByTestId(/^(plan-card|settings-mera-ai|settings-group-general)$/).map((n) => n.props.testID);
    expect(ids).toEqual(['plan-card', SWITCH, 'settings-group-general']);
});

it.each([
    ['free days not used', { serverTier: 'free', trialOffer: { eligible: true, days: 30, endsAt: null } }, false, 'You have 30 free days. They start when you turn it on.'],
    ['no free days left', { serverTier: 'free', trialOffer: { eligible: false, days: 30, endsAt: null } }, false, 'Turning it on needs a plan.'],
    ['free days running', { serverTier: 'individual', serverPaid: false, trialEndsAt: ends.toISOString() }, true, FREE_UNTIL],
    ['a plan', { serverTier: 'individual', serverPaid: true }, true, null],
])('%s: shows the state and the same line as setup', async (_name, seed, checked, line) => {
    useSubscriptionStore.setState(seed);
    await render(<AppPreferencesTab />);
    expect(sw().props.accessibilityState).toMatchObject({ checked, disabled: false });
    if (line) expect(screen.getByTestId(`${SWITCH}-line`)).toHaveTextContent(line);
    else expect(screen.queryByTestId(`${SWITCH}-line`)).toBeNull();
});

it('turns Mera AI off and on again, and keeps the choice on the phone', async () => {
    useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: true });
    await render(<AppPreferencesTab />);
    await press();
    await waitFor(async () => expect(await getSetting(MERA_AI_OFF_KEY)).toBe('1'));
    expect(sw().props.accessibilityState).toMatchObject({ checked: false });
    await press();
    await waitFor(async () => expect(await getSetting(MERA_AI_OFF_KEY)).toBeNull());
    expect(sw().props.accessibilityState).toMatchObject({ checked: true });
});
