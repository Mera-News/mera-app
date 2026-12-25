// What View Plans hands the paywall, seen at the RevenueCat edge: which offering, which custom variables, which locale.
import i18n from 'i18next';
import { getLocales } from 'expo-localization';
import { PixelRatio, Platform } from 'react-native';
import Purchases from 'react-native-purchases';
import RevenueCatUI from 'react-native-purchases-ui';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useManageSubscription } from '@/components/custom/config-mera/useManageSubscription';
import { __resetAppRestartForTests } from '@/lib/app-restart';
import { settleDialog, useDialogQueue } from '@/lib/dialog';
import { ensureLocale } from '@/lib/i18n';
import { checkRequirements } from '@/lib/mera-protocol-toolkit/core/systemRequirements';
import { configureRevenueCat } from '@/lib/revenuecat';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { SUPPORTED_LANGUAGES } from '@/lib/supported-languages';
import { refreshFreeLiveChat } from '@/lib/subscription/live-chat';
import { initI18nEn, useFakeClock } from '@/test/helpers';
import { installOnDeviceLlm } from '@/test/helpers/on-device-llm';

jest.mock('@/modules/mera-on-device-llm', () => require('@/test/helpers/on-device-llm').onDeviceLlmModule);
jest.mock('@/lib/mera-protocol-toolkit/core/systemRequirements', () => ({
    ...jest.requireActual('@/lib/mera-protocol-toolkit/core/systemRequirements'),
    checkRequirements: jest.fn(async () => ({ supported: false })),
}));

const presentPaywall = RevenueCatUI.presentPaywall as unknown as jest.Mock;
const sdk = Purchases as unknown as Record<'getOfferings' | 'getCustomerInfo' | 'overridePreferredLocale', jest.Mock>;
const phoneRunsAi = checkRequirements as unknown as jest.Mock;

type Prices = Partial<Record<'im' | 'iy' | 'pm' | 'py', [number, string?]>>;
const SOLD = { im: 'monthly-individual', iy: 'yearly-individual', pm: 'monthly-professional', py: 'yearly-professional' };
const EURO: Prices = { im: [4.99], iy: [49.99], pm: [12.49], py: [124.99] };
const offering = (identifier: string, prices: Prices = EURO, metadata: Record<string, unknown> = {}) => ({
    identifier,
    metadata,
    availablePackages: (Object.keys(prices) as (keyof typeof SOLD)[]).map((c) => {
        const [price, currencyCode = 'EUR'] = prices[c]!;
        const plan = SOLD[c].split('-').reverse().join('-');
        return { identifier: SOLD[c], product: { identifier: `mera_news_subscriptions:mera-news-${plan}`, price, currencyCode, priceString: `€${price}` } };
    }),
});
function sells(...offerings: ReturnType<typeof offering>[]) {
    sdk.getOfferings.mockResolvedValue({ current: null, all: Object.fromEntries(offerings.map((o) => [o.identifier, o])) });
}
const LIVE = 'mera-news-free-plan';
/** The store's record of a plan bought on Google Play, where the base plan is a field of its own. */
const pays = (tier: string, plan: string, store = 'PLAY_STORE', expirationDate: string | null = null) => {
    const id = `mera-news-${tier}-plan`;
    return { entitlements: { active: { [id]: { identifier: id, isActive: true, store, willRenew: store !== 'PROMOTIONAL', expirationDate, productIdentifier: 'mera_news_subscriptions', productPlanIdentifier: plan } } } };
};

const realOS = Object.getOwnPropertyDescriptor(Platform, 'OS')!;
const onAndroid = () => Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'android' });
/** This phone can run Mera AI, and Apple Intelligence is on or off. */
function runsAi(available = true) {
    phoneRunsAi.mockResolvedValue({ supported: true });
    installOnDeviceLlm({ availability: available ? { available, reason: null } : { available, reason: 'appleIntelligenceNotEnabled' } });
}

/** Taps View Plans; answers the custom variables the paywall got, as plain strings. */
async function viewPlans(): Promise<Record<string, string>> {
    const hook = await renderHook(() => useManageSubscription());
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    await act(() => hook.result.current.handleViewPlans());
    const vars = presentPaywall.mock.lastCall![0].customVariables ?? {};
    return Object.fromEntries(Object.entries<{ value: string }>(vars).map(([k, v]) => [k, v.value]));
}

beforeEach(async () => {
    // The purchase hold arms a ceiling timer; a real clock would keep the worker alive.
    useFakeClock(Date.now(), { advanceTimers: true });
    await initI18nEn();
    configureRevenueCat();
    sdk.overridePreferredLocale = jest.fn(async () => {});
    sdk.getCustomerInfo.mockResolvedValue({ entitlements: { active: {} } });
    phoneRunsAi.mockResolvedValue({ supported: false });
    installOnDeviceLlm({ availability: { available: false, reason: 'deviceNotEligible' } });
    useDialogQueue.setState({ queue: [] });
    useSubscriptionStore.setState({ customerInfo: null });
    presentPaywall.mockClear();
    sells(offering(LIVE));
});
afterEach(async () => {
    Object.defineProperty(Platform, 'OS', realOS);
    __resetAppRestartForTests();
    jest.restoreAllMocks();
    await i18n.changeLanguage('en');
});

describe('the paywall gets its values from the app', () => {
    test('a Free reader opens on Individual by the month, with store prices and the saving per plan', async () => {
        const v = await viewPlans();
        expect(presentPaywall.mock.lastCall![0].offering.identifier).toBe(LIVE);
        expect(v).toMatchObject({
            app_text: '1', start: 'im', mine: '', sub: '', phone_ai: '', live_paid: '',
            title_i: 'Mera News Individual', price_im: '€4.99/month', price_py: '€124.99/year', sub_p: 'Subscribe to Professional', live: 'Live chat with our team',
            legal_iy: '€49.99/year. Renews automatically. Cancel anytime.', save_i: 'Save 16%', save_p: 'Save 16%',
        });
    });

    test.each([[4.99, 53.99, 'Save 9%'], [10, 60, 'Save 50%'], [10, 108, 'Save 10%'], [10, 118.9, '']])('the saving is never rounded up: %d a month, %d a year', async (month, year, save) => {
        sells(offering(LIVE, { im: [month], iy: [year] }));
        expect(await viewPlans()).toMatchObject({ save_i: save });
    });

    test('a saving under 1%, a missing yearly plan or two currencies show no saving', async () => {
        sells(offering(LIVE, { im: [5], iy: [59.9], pm: [12.49] }));
        expect(await viewPlans()).toMatchObject({ save_i: '', save_p: '' });
        sells(offering(LIVE, { im: [5], iy: [50, 'USD'], pm: [10], py: [140] }));
        expect(await viewPlans()).toMatchObject({ save_i: '', save_p: '' });
    });

    test.each([
        ['individual', 'mera-news-individual-monthly', 'im', 'pm'],
        ['individual', 'mera-news-individual-yearly', 'iy', 'py'],
        ['professional', 'mera-news-professional-monthly', 'pm', 'py'],
        ['professional', 'mera-news-professional-yearly', 'py', 'py'],
        ['individual', 'a-plan-no-longer-sold', '', 'pm'],
    ])('a subscriber on %s (%s) sees the plan they hold and opens on the one they can move to', async (tier, plan, mine, start) => {
        onAndroid();
        sdk.getCustomerInfo.mockResolvedValue(pays(tier, plan));
        runsAi();
        expect(await viewPlans()).toMatchObject({ sub: '1', mine, start, phone_ai: '' });
    });

    test('the Free column has Mera AI only where it can run on this phone now', async () => {
        runsAi();
        expect(await viewPlans()).toMatchObject({ phone_ai: '1', sub: '' });
        runsAi(false);
        expect(await viewPlans()).toMatchObject({ phone_ai: '' });
    });

    test('large text asks for the larger layouts', async () => {
        jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1.3);
        expect(await viewPlans()).toMatchObject({ grow: 'l' });
        jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(2);
        expect(await viewPlans()).toMatchObject({ text: 'xl', grow: 'xl' });
    });

    test('values that cannot be made never keep the paywall shut', async () => {
        jest.spyOn(PixelRatio, 'getFontScale').mockImplementation(() => { throw new Error('no window'); });
        expect(await viewPlans()).toEqual({});
        expect(presentPaywall.mock.lastCall![0].offering.identifier).toBe(LIVE);
    });

    test('live chat turned off for Free on the offering: the paywall lists it as paid only', async () => {
        sells(offering(LIVE, EURO, { live_chat_free: false }));
        await refreshFreeLiveChat();
        expect((await viewPlans()).live_paid).toBe('1');
        sells(offering(LIVE));
        await refreshFreeLiveChat();
        expect((await viewPlans()).live_paid).toBe('');
    });

    test('every app language has every text, with nothing left to fill in', async () => {
        for (const { code } of SUPPORTED_LANGUAGES) {
            ensureLocale(code);
            await i18n.changeLanguage(code);
            const { start, mine, sub, phone_ai, live_paid, small, wide, tight, row, text, grow, ...texts } = await viewPlans();
            expect(Object.keys(texts)).toHaveLength(44);
            for (const [key, value] of Object.entries(texts)) {
                expect(`${code} ${key} ${value}`).not.toMatch(/ $|\{|undefined|paywall\.|\.\. |[—–]/);
            }
            if (code !== 'en') expect(texts.talk).not.toBe('Talk to Mera AI anytime');
        }
    });
});

describe('the live offering can hand over to another one', () => {
    const NEXT = 'switch-compare';
    beforeEach(() => sells(offering(LIVE, EURO, { paywall_offering: NEXT }), offering(NEXT)));

    test('its metadata names the offering to show', async () => {
        await viewPlans();
        expect(presentPaywall.mock.lastCall![0].offering.identifier).toBe(NEXT);
        expect(sdk.overridePreferredLocale).not.toHaveBeenCalled();
    });

    test('a named offering that is not there leaves the live one', async () => {
        sells(offering(LIVE, EURO, { paywall_offering: NEXT }));
        await viewPlans();
        expect(presentPaywall.mock.lastCall![0].offering.identifier).toBe(LIVE);
    });

    test('Urdu on an English phone lays the paywall out right to left, and only while it is open', async () => {
        ensureLocale('ur');
        await i18n.changeLanguage('ur');
        await viewPlans();
        expect(sdk.overridePreferredLocale.mock.calls).toEqual([['ar_SA'], [null]]);
    });

    test('English on an Arabic phone lays it out left to right', async () => {
        (getLocales as jest.Mock).mockReturnValueOnce([{ languageCode: 'ar' }]);
        await viewPlans();
        expect(sdk.overridePreferredLocale.mock.calls).toEqual([['en_US'], [null]]);
    });
});

describe('a plan paid somewhere else is never sold a second time', () => {
    /** Taps View Plans; answers the notice shown instead of the paywall, closed with its one button. */
    async function notice() {
        const hook = await renderHook(() => useManageSubscription());
        await waitFor(() => expect(hook.result.current.loading).toBe(false));
        let shown: string | undefined;
        await act(async () => {
            const done = hook.result.current.handleViewPlans();
            await waitFor(() => expect(presentPaywall.mock.calls.length + useDialogQueue.getState().queue.length).toBe(1));
            const [request] = useDialogQueue.getState().queue;
            if (request) {
                shown = `${request.title}: ${request.body}`;
                settleDialog(request.id, true);
            }
            await done;
        });
        expect(presentPaywall).not.toHaveBeenCalled();
        return shown;
    }

    test('a Google Play plan on an iPhone: says where it is billed, and names no other store', async () => {
        sdk.getCustomerInfo.mockResolvedValue(pays('individual', 'mera-news-individual-monthly'));
        expect(await notice()).toBe('Mera News Individual: Your plan is billed through the store where you bought it. You can change or cancel it there.');
    });

    test('an App Store plan on Android names the App Store', async () => {
        onAndroid();
        sdk.getCustomerInfo.mockResolvedValue(pays('professional', 'mera-news-professional-yearly', 'APP_STORE'));
        expect(await notice()).toBe('Mera News Professional: Billed through the App Store. Cancel any time in your Apple account.');
    });

    test('a plan we granted says when it ends', async () => {
        sdk.getCustomerInfo.mockResolvedValue(pays('individual', 'x', 'PROMOTIONAL', '2027-03-05T12:00:00Z'));
        expect(await notice()).toBe("Mera News Individual: Promo access · ends March 5, 2027, won't renew");
    });

    test("the store is asked again at the tap, so an old answer on this phone cannot open the paywall", async () => {
        const hook = await renderHook(() => useManageSubscription());
        await waitFor(() => expect(hook.result.current.loading).toBe(false));
        sdk.getCustomerInfo.mockResolvedValue(pays('individual', 'mera-news-individual-monthly'));
        expect(useSubscriptionStore.getState().customerInfo?.entitlements.active).toEqual({});
        await act(async () => { void hook.result.current.handleViewPlans(); await waitFor(() => expect(useDialogQueue.getState().queue).toHaveLength(1)); });
        expect(presentPaywall).not.toHaveBeenCalled();
    });

    test.each([['this phone\'s own store', 'individual', 'APP_STORE'], ['a granted Free plan', 'starter', 'PROMOTIONAL']])('%s still opens the paywall', async (_, tier, store) => {
        sdk.getCustomerInfo.mockResolvedValue(pays(tier, 'x', store));
        await viewPlans();
        expect(presentPaywall).toHaveBeenCalledTimes(1);
    });
});
