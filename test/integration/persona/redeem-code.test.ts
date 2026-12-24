// Manage plan > Redeem a code: the store runs offer codes. The purchase hold is taken BEFORE the
// platform call (the sheet or the Play page is a departure). Faked at the edge: the RevenueCat SDK
// (setup mock) and Linking.
import Purchases from 'react-native-purchases';
import { Platform } from 'react-native';
import { settleDialog, useDialogQueue } from '@/lib/dialog';
import { __resetAppRestartForTests, activeHolds } from '@/lib/app-restart';
import { configureRevenueCat } from '@/lib/revenuecat';
import { redeemOfferCode } from '@/lib/subscription/redeem-code';
import { initI18nEn, useFakeClock } from '@/test/helpers';

const presentSheet = (Purchases as unknown as { presentCodeRedemptionSheet: jest.Mock }).presentCodeRedemptionSheet;
const getCustomerInfo = (Purchases as unknown as { getCustomerInfo: jest.Mock }).getCustomerInfo;
const originalOS = Platform.OS;
const setOS = (os: 'ios' | 'android') => Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os });

beforeEach(() => {
    // The hold arms a ceiling timer; a real clock would keep the worker alive.
    useFakeClock(Date.now(), { advanceTimers: true });
    __resetAppRestartForTests();
});
afterEach(() => {
    presentSheet.mockClear();
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS, writable: true });
});

it('iOS presents the code redemption sheet, holding restarts first', async () => {
    setOS('ios');
    let heldAtCall: string[] = [];
    presentSheet.mockImplementationOnce(async () => {
        heldAtCall = activeHolds();
    });
    const openPlans = jest.fn(async () => {});
    await redeemOfferCode(openPlans);
    expect(openPlans).not.toHaveBeenCalled();
    expect(presentSheet).toHaveBeenCalledTimes(1);
    expect(heldAtCall).toContain('purchase');
});

// The first showDialog loads the language store lazily, which takes real time on a cold jest worker.
const frontDialog = async () => {
    for (let i = 0; i < 400 && !useDialogQueue.getState().queue.length; i++) await new Promise((r) => setImmediate(r));
    return useDialogQueue.getState().queue[0];
};

jest.setTimeout(30000);

describe('iOS, with a plan already active', () => {
    const id = 'mera-news-individual-plan';
    const paidIn = (store: string, expirationDate: string | null = null) =>
        getCustomerInfo.mockResolvedValue({ entitlements: { active: { [id]: { identifier: id, isActive: true, store, expirationDate } } } });
    beforeEach(async () => {
        await initI18nEn();
        configureRevenueCat();
        useDialogQueue.setState({ queue: [] });
        setOS('ios');
    });
    afterEach(() => getCustomerInfo.mockResolvedValue({ entitlements: { active: {} } }));

    it.each([
        ['bought on Google Play', 'PLAY_STORE', null, 'Your plan is billed through the store where you bought it. You can change or cancel it there.'],
        ['granted by us', 'PROMOTIONAL', '2027-03-05T12:00:00Z', "Promo access · ends March 5, 2027, won't renew"],
    ])('%s: the View plans notice shows in place of the code sheet, which would start a second plan', async (_, store, ends, body) => {
        paidIn(store, ends);
        const done = redeemOfferCode(jest.fn(async () => {}));
        const front = await frontDialog();
        expect(front).toMatchObject({ title: 'Mera News Individual', body });
        settleDialog(front.id, true);
        await done;
        expect(presentSheet).not.toHaveBeenCalled();
    });

    it('an App Store plan still gets the code sheet', async () => {
        paidIn('APP_STORE');
        await redeemOfferCode(jest.fn(async () => {}));
        expect(presentSheet).toHaveBeenCalledTimes(1);
    });
});

it('Android explains the billing sheet, then opens the plans only on confirm', async () => {
    setOS('android');
    const openPlans = jest.fn(async () => {});
    const done = redeemOfferCode(openPlans);
    const front = await frontDialog();
    expect(front).toBeDefined();
    expect(openPlans).not.toHaveBeenCalled();
    settleDialog(front.id, true);
    await done;
    expect(openPlans).toHaveBeenCalledTimes(1);
    expect(presentSheet).not.toHaveBeenCalled();
});

it('Android opens nothing when the reader cancels', async () => {
    setOS('android');
    const openPlans = jest.fn(async () => {});
    const done = redeemOfferCode(openPlans);
    settleDialog((await frontDialog()).id, false);
    await done;
    expect(openPlans).not.toHaveBeenCalled();
});

it('never throws when the store refuses', async () => {
    setOS('ios');
    presentSheet.mockRejectedValueOnce(new Error('not configured'));
    await expect(redeemOfferCode(jest.fn(async () => {}))).resolves.toBeUndefined();
    expect(activeHolds()).toContain('purchase');
});
