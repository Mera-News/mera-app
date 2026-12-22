// Mera AI access (Free vs on): the pure verdict, the cold-start rows, the host answer and the flip
// signal the package needs. Real subscription store, real settings rows (in-memory DB), real client
// gate; the host is the app's own registered one. Nothing mocked.
import { onMeraAiAccessChange, meraAiAllowed, __resetMeraAiAccessForTests } from '@/lib/subscription/ai-access-gate';
import { deleteSetting, getSetting, setSetting } from '@/lib/database/services/setting-service';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { TOPIC_SIGNAL_SINCE_KEY } from '@/lib/database/services/topic-signal-service';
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
import { RELEVANCE_MODEL } from '@/lib/mera-protocol-toolkit/core/model-catalog';
import { placeDownloadedModel, resetFileSystem } from '@/test/helpers/fs';
import { installOnDeviceLlm, onDeviceLlmModule } from '@/test/helpers/on-device-llm';
import { advanceUntilDone, useFakeClock } from '@/test/helpers/clock';
import '@/lib/app-host';

// expo-device as the setup mocks it, plus a model id the test sets (none: today's answer, allowed).
let mockModelId: string | null = null;
jest.mock('expo-device', () => ({ isDevice: true, osVersion: '18.0', get modelId() { return mockModelId; } }));
jest.mock('expo-file-system', () => require('@/test/helpers/fs').fileSystemModule);
jest.mock('@/modules/mera-on-device-llm', () => require('@/test/helpers/on-device-llm').onDeviceLlmModule);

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
        mockModelId = null;
        useSubscriptionStore.getState().reset();
        resetMeraAi();
        __resetMeraAiAccessForTests();
        useMeraProtocolStore.setState({ processingMode: ProcessingMode.Cloud, chatInCloud: false });
        resetFileSystem();
        installOnDeviceLlm();
        placeDownloadedModel(RELEVANCE_MODEL.modelId);
    });

    it('turns Free on while On this phone, and only then', async () => {
        await hydrateMeraAi();
        plan('none');
        expect(getMeraAi()).toBe('off');
        mode(ProcessingMode.OnDevice);
        await settle();
        expect(getMeraAi()).toBe('on');
        expect(getPlanAi()).toBe('off');
        mode(ProcessingMode.Cloud);
        expect(getMeraAi()).toBe('off');
    });

    it('stays Free with On this phone stored but no model on the phone, from the first answer', async () => {
        resetFileSystem();
        await setSetting(LAST_KNOWN_TIER_SETTING_KEY, 'none');
        await setSetting('mera_processing_mode', ProcessingMode.OnDevice);
        await hydrateMeraAi();
        expect(getMeraAi()).toBe('off');
        // The download lands.
        placeDownloadedModel(RELEVANCE_MODEL.modelId);
        useMeraProtocolStore.setState({ modelState: 'downloaded' });
        await settle();
        expect(getMeraAi()).toBe('on');
        useMeraProtocolStore.setState({ modelState: 'not_downloaded' });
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
        await settle();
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

    it('stays Free from the first answer on a phone older than iPhone 17, model and all', async () => {
        mockModelId = 'iPhone17,1';
        await setSetting(LAST_KNOWN_TIER_SETTING_KEY, 'none');
        await setSetting('mera_processing_mode', ProcessingMode.OnDevice);
        const seen: string[] = [];
        const off = useSubscriptionStore.subscribe(() => seen.push(getMeraAi()));
        await hydrateMeraAi();
        await settle();
        off();
        expect(getMeraAi()).toBe('off');
        expect(seen).not.toContain('on');
    });

    it('a cold start never goes off and back on for Free with the model there, so quiet topics keep their clock', async () => {
        await setSetting(LAST_KNOWN_TIER_SETTING_KEY, 'none');
        await setSetting('mera_processing_mode', ProcessingMode.OnDevice);
        await setSetting(TOPIC_SIGNAL_SINCE_KEY, '2026-01-01T00:00:00.000Z');
        const flips: boolean[] = [];
        onMeraAiAccessChange((allowed) => flips.push(allowed));
        const seen: string[] = [];
        const off = useSubscriptionStore.subscribe(() => seen.push(getMeraAi()));
        // The built-in model answers later than the stored rows are read, as on a phone.
        const slow = jest
            .spyOn(onDeviceLlmModule, 'availability')
            .mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({ available: true, reason: null }), 50)));
        await hydrateMeraAi();
        await new Promise((r) => setTimeout(r, 100));
        off();
        slow.mockRestore();
        expect(getMeraAi()).toBe('on');
        expect(seen).not.toContain('off');
        expect(flips).toEqual([]);
        expect(await getSetting(TOPIC_SIGNAL_SINCE_KEY)).toBe('2026-01-01T00:00:00.000Z');
    });

    it('a model check that never answers holds launch for 2 s only, and a late answer still unlocks', async () => {
        let answer!: (a: { available: true; reason: null }) => void;
        const hung = jest
            .spyOn(onDeviceLlmModule, 'availability')
            .mockReturnValue(new Promise((resolve) => (answer = resolve)));
        const turn = () => new Promise((r) => setImmediate(r));
        await setSetting(LAST_KNOWN_TIER_SETTING_KEY, 'none');
        await setSetting('mera_processing_mode', ProcessingMode.OnDevice);
        useFakeClock(NOW);
        let launched = false;
        void hydrateMeraAi().then(() => (launched = true));
        while (!hung.mock.calls.length) await turn();
        await jest.advanceTimersByTimeAsync(1999);
        expect(launched).toBe(false);
        await jest.advanceTimersByTimeAsync(1);
        for (let i = 0; i < 50 && !launched; i++) await turn();
        expect(launched).toBe(true);
        expect(getMeraAi()).toBe('off');
        answer({ available: true, reason: null });
        for (let i = 0; i < 50 && getMeraAi() !== 'on'; i++) await turn();
        expect(getMeraAi()).toBe('on');
        hung.mockRestore();
    });

    it('leaves no timer behind when the model check answers in time', async () => {
        await setSetting(LAST_KNOWN_TIER_SETTING_KEY, 'none');
        await setSetting('mera_processing_mode', ProcessingMode.OnDevice);
        useFakeClock(NOW);
        await advanceUntilDone(hydrateMeraAi());
        expect(getMeraAi()).toBe('on');
        expect(jest.getTimerCount()).toBe(0);
    });

    const chat = () => useMeraProtocolStore.getState().chatInCloud;
    const storeChatOn = async (tier: string | null) => {
        if (tier) await setSetting(LAST_KNOWN_TIER_SETTING_KEY, tier);
        await setSetting('mera_processing_mode', ProcessingMode.OnDevice);
        await setSetting('mera_chat_in_cloud', 'true');
        await hydrateMeraAi();
    };
    const saved = async () => {
        await settle();
        return getSetting('mera_chat_in_cloud');
    };

    it('keeps chat on the phone on Free, however the store is re-read, and never rewrites the choice', async () => {
        await storeChatOn('none');
        expect(chat()).toBe(false);
        await useMeraProtocolStore.getState().hydrateFromDb();
        expect(chat()).toBe(false);
        useMeraProtocolStore.setState({ chatInCloud: true });
        expect(chat()).toBe(false);
        expect(await saved()).toBe('true');
    });

    it('keeps chat on the phone while the plan is unknown, from before the stores are read', async () => {
        await setSetting('mera_processing_mode', ProcessingMode.OnDevice);
        await setSetting('mera_chat_in_cloud', 'true');
        const hydration = hydrateMeraAi();
        const seen: boolean[] = [];
        const off = useMeraProtocolStore.subscribe((s) => seen.push(s.chatInCloud));
        await hydration;
        off();
        expect(chat()).toBe(false);
        expect(seen.at(-1) ?? false).toBe(false);
        plan('individual');
        await settle();
        expect(chat()).toBe(true);
    });

    it('a paid reader with an old trial end stored gets cloud chat back once the server answers', async () => {
        await setSetting(TRIAL_ENDS_AT_KEY, iso(Date.now() - 1000));
        await storeChatOn('individual');
        expect(await saved()).toBe('true');
        useSubscriptionStore.getState().setServerBilling({ subscriptionTier: 'individual', entitlementExpiresAt: iso(Date.now() + 86_400_000) });
        await settle();
        expect(chat()).toBe(true);
    });

    it('a paid reader whose cached tier says none gets cloud chat back once RevenueCat answers', async () => {
        await storeChatOn('none');
        expect(await saved()).toBe('true');
        useSubscriptionStore.setState({ tier: 'individual' });
        await settle();
        expect(chat()).toBe(true);
    });

    it('keeps cloud chat for a paid plan', async () => {
        await storeChatOn('individual');
        expect(chat()).toBe(true);
    });
});
