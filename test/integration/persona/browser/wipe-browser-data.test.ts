// Account deletion and sign-out wipe through wipeAllLocalUserData, which clears every site's data.
import { wipeAllLocalUserData } from '@/lib/security/local-wipe';

const mockWipeAll = jest.fn(async () => undefined);
jest.mock('mera-news-browser', () => ({ wipeAll: () => mockWipeAll() }));

it('clears the in-app browser sites on a local wipe', async () => {
  await wipeAllLocalUserData();
  expect(mockWipeAll).toHaveBeenCalledTimes(1);
});

it('a failing browser module never blocks the wipe', async () => {
  mockWipeAll.mockRejectedValueOnce(new Error('native gone'));
  await expect(wipeAllLocalUserData()).resolves.toBeUndefined();
});
