// useOnboardingModelReach and warmOnboardingModels against the gateway mock (cloud) and the scripted
// built-in model (device).
import { act, renderHook } from '@testing-library/react-native';
import { ProcessingMode } from '@/lib/generated/graphql-types';
import { useOnboardingModelReach, warmOnboardingModels } from '@/lib/hooks/use-onboarding-ai';
import { useChatReadiness } from '@/lib/llm/prewarm';
import { useMeraProtocolStore } from '@/lib/stores/mera-protocol-store';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { gatewayCalls, mockGateway, server } from '@/test/helpers';
import { installOnDeviceLlm, onDeviceLlmAvailabilityReads, onDeviceLlmPrewarms, setOnDeviceLlmAvailability } from '@/test/helpers/on-device-llm';
import { fakeClock, resetTransport } from '@/test/integration/chat/transport/transport-kit';

jest.mock('@/modules/mera-on-device-llm', () => require('@/test/helpers/on-device-llm').onDeviceLlmModule);

const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); });

beforeEach(async () => {
    await resetTransport();
    fakeClock();
    server.use(...mockGateway(() => 'ready'));
    installOnDeviceLlm();
    useMeraProtocolStore.setState({ processingMode: ProcessingMode.Cloud });
    useNetworkStore.setState({ isConnected: true });
    useChatReadiness.setState({ status: 'idle' });
});

describe('useOnboardingModelReach', () => {
    it('is none offline, cloud when connected, none while readiness is error', async () => {
        useNetworkStore.setState({ isConnected: false });
        const h = await renderHook(() => useOnboardingModelReach());
        expect(h.result.current).toBe('none');
        await act(async () => useNetworkStore.setState({ isConnected: true }));
        expect(h.result.current).toBe('cloud');
        await act(async () => useChatReadiness.setState({ status: 'error' }));
        expect(h.result.current).toBe('none');
    });

    it('on device is device only when the built-in model is available, checked once per language', async () => {
        useMeraProtocolStore.setState({ processingMode: ProcessingMode.OnDevice });
        setOnDeviceLlmAvailability({ available: false, reason: 'notEnabled' } as never);
        const first = await renderHook(() => useOnboardingModelReach());
        await settle();
        expect(first.result.current).toBe('none');
        await first.unmount();
        const reads = onDeviceLlmAvailabilityReads().length;
        const second = await renderHook(() => useOnboardingModelReach());
        await settle();
        expect(onDeviceLlmAvailabilityReads().length).toBe(reads);
        await second.unmount();
    });
});

describe('device reach and warm-up', () => {
    it('is device when the built-in model is available, and warms it once', async () => {
        useAppLanguageStore.setState({ appLanguage: 'nl' });
        useMeraProtocolStore.setState({ processingMode: ProcessingMode.OnDevice });
        const h = await renderHook(() => useOnboardingModelReach());
        await settle();
        expect(h.result.current).toBe('device');
        // The phone's model needs no network.
        await act(async () => useNetworkStore.setState({ isConnected: false }));
        expect(h.result.current).toBe('device');
        await act(async () => useNetworkStore.setState({ isConnected: true }));
        warmOnboardingModels();
        warmOnboardingModels();
        await settle();
        expect(onDeviceLlmPrewarms()).toBe(1);
        expect(gatewayCalls('chat')).toEqual([]);
        await h.unmount();
        useAppLanguageStore.setState({ appLanguage: 'en' });
    });
});

describe('warmOnboardingModels', () => {
    afterEach(() => useSubscriptionStore.setState({ serverTier: null }));

    it('cloud: pings once however often it is called, and never throws', async () => {
        useSubscriptionStore.setState({ serverTier: 'individual' });
        expect(() => { warmOnboardingModels(); warmOnboardingModels(); }).not.toThrow();
        await settle();
        warmOnboardingModels();
        await settle();
        for (let i = 0; i < 40; i++) await act(async () => { await jest.advanceTimersByTimeAsync(500); });
        expect(gatewayCalls('chat').length).toBe(1);
        expect(onDeviceLlmPrewarms()).toBe(0);
    });

    it('Free: sends no chat-lane ping, so readiness never turns error and follow suggestions stay open', async () => {
        useAppLanguageStore.setState({ appLanguage: 'de' });
        useSubscriptionStore.setState({ serverTier: 'none' });
        warmOnboardingModels();
        await settle();
        for (let i = 0; i < 40; i++) await act(async () => { await jest.advanceTimersByTimeAsync(500); });
        expect(gatewayCalls('chat')).toEqual([]);
        expect(useChatReadiness.getState().status).not.toBe('error');
        useAppLanguageStore.setState({ appLanguage: 'en' });
    });
});
