// Mera AI access (Free vs on): the pure verdict, the cold-start rows, the host answer and the flip
// signal the package needs. Real subscription store, real settings rows (in-memory DB), real client
// gate; the host is the app's own registered one. Nothing mocked.
import { onMeraAiAccessChange, meraAiAllowed, __resetMeraAiAccessForTests } from '@/lib/subscription/ai-access-gate';
import { deleteSetting, getSetting, setSetting } from '@/lib/database/services/setting-service';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { LAST_KNOWN_TIER_SETTING_KEY } from '@/lib/subscription/last-known-tier';
import {
    deriveMeraAi,
    getMeraAi,
    getPlanAi,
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

describe('Mera AI on this phone', () => {
    const mode = (processingMode: ProcessingMode) => useMeraProtocolStore.setState({ processingMode });
    const plan = (subscriptionTier: string) => useSubscriptionStore.getState().setServerBilling({ subscriptionTier });
    const settle = () => new Promise((r) => setTimeout(r, 20));

    beforeEach(() => {
        useSubscriptionStore.getState().reset();
        resetMeraAi();
        __resetMeraAiAccessForTests();
        useMeraProtocolStore.setState({ processingMode: ProcessingMode.Cloud, chatInCloud: false });
    });

    it('turns Free on while On this phone, and only then', () => {
        plan('none');
        expect(getMeraAi()).toBe('off');
        mode(ProcessingMode.OnDevice);
        expect(getMeraAi()).toBe('on');
        expect(getPlanAi()).toBe('off');
    });

    it('leaves unknown unknown', () => {
        mode(ProcessingMode.OnDevice);
        expect(getMeraAi()).toBe('unknown');
        expect(getPlanAi()).toBe('unknown');
    });

    it('tells subscribers when the mode flips, both ways', async () => {
        const seen: boolean[] = [];
        onMeraAiAccessChange((allowed) => seen.push(allowed));
        await hydrateMeraAi();
        plan('none');
        mode(ProcessingMode.OnDevice);
        mode(ProcessingMode.Cloud);
        expect(seen).toEqual([false, true, false]);
    });

    it('a cold start reads the stored mode before it settles', async () => {
        await setSetting(LAST_KNOWN_TIER_SETTING_KEY, 'none');
        await setSetting('mera_processing_mode', ProcessingMode.OnDevice);
        await hydrateMeraAi();
        expect(getMeraAi()).toBe('on');
        expect(getPlanAi()).toBe('off');
    });

    it('switches cloud chat off on Free, stored row included, and again if it comes back', async () => {
        await setSetting(LAST_KNOWN_TIER_SETTING_KEY, 'none');
        await setSetting('mera_processing_mode', ProcessingMode.OnDevice);
        await setSetting('mera_chat_in_cloud', 'true');
        await hydrateMeraAi();
        expect(useMeraProtocolStore.getState().chatInCloud).toBe(false);
        await settle();
        expect(await getSetting('mera_chat_in_cloud')).toBe('false');
        useMeraProtocolStore.setState({ chatInCloud: true });
        expect(useMeraProtocolStore.getState().chatInCloud).toBe(false);
    });

    it.each([
        ['the plan is unknown', null],
        ['the plan is paid', 'individual'],
    ])('keeps cloud chat while %s', async (_name, tier) => {
        if (tier) await setSetting(LAST_KNOWN_TIER_SETTING_KEY, tier);
        await setSetting('mera_processing_mode', ProcessingMode.OnDevice);
        await setSetting('mera_chat_in_cloud', 'true');
        await hydrateMeraAi();
        expect(useMeraProtocolStore.getState().chatInCloud).toBe(true);
    });
});
