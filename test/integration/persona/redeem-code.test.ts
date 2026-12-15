// Manage plan > Redeem a code: the store runs offer codes. The purchase hold is taken BEFORE the
// platform call (the sheet or the Play page is a departure). Faked at the edge: the RevenueCat SDK
// (setup mock) and Linking.
import Purchases from 'react-native-purchases';
import { Platform } from 'react-native';
import { settleDialog, useDialogQueue } from '@/lib/dialog';
import { __resetAppRestartForTests, activeHolds } from '@/lib/app-restart';
import { redeemOfferCode } from '@/lib/subscription/redeem-code';
import { useFakeClock } from '@/test/helpers';

const presentSheet = (Purchases as unknown as { presentCodeRedemptionSheet: jest.Mock }).presentCodeRedemptionSheet;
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
