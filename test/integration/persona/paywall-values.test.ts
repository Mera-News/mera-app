// What View Plans hands the paywall, seen at the RevenueCat edge: which offering, which custom variables, which locale.
import i18n from 'i18next';
import { getLocales } from 'expo-localization';
import { PixelRatio } from 'react-native';
import Purchases from 'react-native-purchases';
import RevenueCatUI from 'react-native-purchases-ui';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useManageSubscription } from '@/components/custom/config-mera/useManageSubscription';
import { __resetAppRestartForTests } from '@/lib/app-restart';
import { ensureLocale } from '@/lib/i18n';
import { checkRequirements } from '@/lib/mera-protocol-toolkit/core/systemRequirements';
import { configureRevenueCat } from '@/lib/revenuecat';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { SUPPORTED_LANGUAGES } from '@/lib/supported-languages';
import { initI18nEn } from '@/test/helpers';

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
const pays = (tier: string, plan: string) => {
    const id = `mera-news-${tier}-plan`;
    return { entitlements: { active: { [id]: { identifier: id, isActive: true, productIdentifier: 'mera_news_subscriptions', productPlanIdentifier: plan } } } };
};

/** Taps View Plans; answers the custom variables the paywall got, as plain strings. */
async function viewPlans(): Promise<Record<string, string>> {
    const hook = await renderHook(() => useManageSubscription());
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    await act(() => hook.result.current.handleViewPlans());
    const vars = presentPaywall.mock.lastCall![0].customVariables ?? {};
    return Object.fromEntries(Object.entries<{ value: string }>(vars).map(([k, v]) => [k, v.value]));
}

beforeEach(async () => {
    await initI18nEn();
    configureRevenueCat();
    sdk.overridePreferredLocale = jest.fn(async () => {});
    sdk.getCustomerInfo.mockResolvedValue({ entitlements: { active: {} } });
    phoneRunsAi.mockResolvedValue({ supported: false });
    useSubscriptionStore.setState({ customerInfo: null });
    presentPaywall.mockClear();
    sells(offering(LIVE));
});
afterEach(async () => {
    __resetAppRestartForTests();
    jest.restoreAllMocks();
    await i18n.changeLanguage('en');
});

describe('the paywall gets its values from the app', () => {
    test('a Free reader opens on Individual by the month, with store prices and the saving per plan', async () => {
        const v = await viewPlans();
        expect(presentPaywall.mock.lastCall![0].offering.identifier).toBe(LIVE);
        expect(v).toMatchObject({
            app_text: '1', start: 'im', mine: '', sub: '', phone_ai: '',
            title_i: 'Mera News Individual', price_im: '€4.99/month', price_py: '€124.99/year', sub_p: 'Subscribe to Professional',
            legal_iy: '€49.99/year. Renews automatically. Cancel anytime.', save_i: 'Save 17%', save_p: 'Save 17%',
        });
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
        sdk.getCustomerInfo.mockResolvedValue(pays(tier, plan));
        phoneRunsAi.mockResolvedValue({ supported: true });
        expect(await viewPlans()).toMatchObject({ sub: '1', mine, start, phone_ai: '' });
    });

    test('on a phone that can run Mera AI, the Free column says so', async () => {
        phoneRunsAi.mockResolvedValue({ supported: true });
        expect(await viewPlans()).toMatchObject({ phone_ai: '1', sub: '' });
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

    test('every app language has every text, with nothing left to fill in', async () => {
        for (const { code } of SUPPORTED_LANGUAGES) {
            ensureLocale(code);
            await i18n.changeLanguage(code);
            const { start, mine, sub, phone_ai, small, wide, tight, row, text, grow, ...texts } = await viewPlans();
            expect(Object.keys(texts)).toHaveLength(45);
            for (const [key, value] of Object.entries(texts)) {
                expect(`${code} ${key} ${value}`).not.toMatch(/ $|\{|undefined|paywall\.|\.\. |[—–]/);
            }
            if (code !== 'en') expect(texts.talk).not.toBe('Talk to Mera anytime');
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
