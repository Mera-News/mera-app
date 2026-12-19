// Mera AI access (Free vs on): the pure verdict, the cold-start rows, the host answer and the flip
// signal the package needs. Real subscription store, real settings rows (in-memory DB), real client
// gate; the host is the app's own registered one. Nothing mocked.
import { onMeraAiAccessChange, meraAiAllowed, __resetMeraAiAccessForTests } from '@/lib/subscription/ai-access-gate';
import { deleteSetting, setSetting } from '@/lib/database/services/setting-service';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { LAST_KNOWN_TIER_SETTING_KEY } from '@/lib/subscription/last-known-tier';
import {
    deriveMeraAi,
    getMeraAi,
    hydrateMeraAi,
    resetMeraAi,
    TRIAL_ENDS_AT_KEY,
    type MeraAiInputs,
} from '@/lib/subscription/use-mera-ai';
import '@/lib/app-host';

const NOW = Date.UTC(2026, 11, 20, 12);
const iso = (ms: number) => new Date(ms).toISOString();
const base: MeraAiInputs = {
    serverTier: null,
    lastKnownTier: null,
    trialEndsAt: null,
    paid: null,
    storeTier: null,
    now: NOW,
};

describe('deriveMeraAi', () => {
    it.each([
        ['nothing has answered', {}, 'unknown'],
        ['server says none (Free)', { serverTier: 'none' }, 'off'],
        ['server says starter (enforcement off)', { serverTier: 'starter' }, 'on'],
        ['server says individual', { serverTier: 'individual' }, 'on'],
        ['server says professional', { serverTier: 'professional' }, 'on'],
        ['cold start, last tier none', { lastKnownTier: 'none' }, 'off'],
        ['cold start, last tier individual', { lastKnownTier: 'individual' }, 'on'],
        ['trial running', { serverTier: 'individual', trialEndsAt: iso(NOW + 1000) }, 'on'],
        ['trial over, server not yet re-read', { serverTier: 'individual', trialEndsAt: iso(NOW - 1) }, 'off'],
        ['cold start after the trial ended', { lastKnownTier: 'individual', trialEndsAt: iso(NOW - 1) }, 'off'],
        ['paid after a trial', { serverTier: 'individual', trialEndsAt: iso(NOW - 1), paid: true }, 'on'],
        ['the store grants while the server lags', { serverTier: 'none', storeTier: 'individual' }, 'on'],
        ['a paid Starter in the store does not grant', { serverTier: 'none', storeTier: 'starter' }, 'off'],
    ] as [string, Partial<MeraAiInputs>, string][])('%s', (_name, over, expected) => {
        expect(deriveMeraAi({ ...base, ...over })).toBe(expected);
    });
});

describe('the host answer and the flip signal', () => {
    beforeEach(() => {
        useSubscriptionStore.getState().reset();
        resetMeraAi();
        __resetMeraAiAccessForTests();
    });

    it('allows while unknown, refuses Free, and tells subscribers on each flip', async () => {
        expect(getMeraAi()).toBe('unknown');
        expect(meraAiAllowed()).toBe(true);
        const seen: boolean[] = [];
        onMeraAiAccessChange((allowed) => seen.push(allowed));
        await hydrateMeraAi(); // starts the watch

        useSubscriptionStore.getState().setServerBilling({ subscriptionTier: 'none' });
        expect(meraAiAllowed()).toBe(false);
        useSubscriptionStore.getState().setServerBilling({ subscriptionTier: 'individual' });
        expect(meraAiAllowed()).toBe(true);
        expect(seen).toEqual([false, true]);
    });

    it('a cold start reads the stored rows: Free stays off, an ended trial is off', async () => {
        await setSetting(LAST_KNOWN_TIER_SETTING_KEY, 'none');
        await hydrateMeraAi();
        expect(getMeraAi()).toBe('off');

        useSubscriptionStore.getState().reset();
        resetMeraAi();
        await setSetting(LAST_KNOWN_TIER_SETTING_KEY, 'individual');
        await setSetting(TRIAL_ENDS_AT_KEY, iso(Date.now() - 60_000));
        await hydrateMeraAi();
        expect(getMeraAi()).toBe('off');

        await deleteSetting(TRIAL_ENDS_AT_KEY);
        await deleteSetting(LAST_KNOWN_TIER_SETTING_KEY);
    });
});
