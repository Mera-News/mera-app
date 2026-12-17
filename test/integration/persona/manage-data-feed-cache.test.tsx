// Settings > Your data: What's on this phone opens the on-device data screen, Clear feed cache asks
// and then runs the one shared clear-and-resync (its order is that module's contract, faked here at
// its edge), and Export reading history is no longer here (Developer only).
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import React from 'react';

import ManageDataScreen from '@/components/custom/config-mera/ManageDataScreen';
import { settleDialog, useDialogQueue } from '@/lib/dialog';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';

const mockClear = jest.fn(async () => undefined);
jest.mock('@/components/custom/config-mera/clear-feed-cache', () => ({ clearFeedCacheAndResync: () => mockClear() }));
jest.mock('@/components/custom/config-mera/DataMeterCard', () => () => null);
jest.mock('@/components/custom/config-mera/WhatMeraKeepsCard', () => () => null);

beforeAll(initI18nEn);
beforeEach(() => {
    mockClear.mockClear();
    jest.spyOn(toastManager, 'showSuccess').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

const answer = async (yes: boolean) => {
    await act(async () => settleDialog(useDialogQueue.getState().queue[0].id, yes));
};

describe('Settings > Your data', () => {
    it("What's on this phone opens the on-device data screen; Export is gone", async () => {
        await render(<ManageDataScreen />);
        expect(screen.queryByTestId('manage-data-export')).toBeNull();
        fireEvent.press(screen.getByTestId('manage-data-on-phone'));
        expect(router.push).toHaveBeenCalledWith('/logged-in/preferences/observability');
    });

    it('Clear feed cache asks first; cancel clears nothing, confirm runs the shared clear once', async () => {
        await render(<ManageDataScreen />);

        fireEvent.press(screen.getByTestId('manage-data-clear-feed-cache'));
        expect(useDialogQueue.getState().queue[0].title).toBe('Clear feed cache');
        await answer(false);
        expect(mockClear).not.toHaveBeenCalled();

        // A tap while the clear runs opens no second dialog and starts no second clear (also Clear profile).
        let finish: () => void = () => undefined;
        mockClear.mockImplementationOnce(() => new Promise<undefined>((res) => { finish = () => res(undefined); }));
        fireEvent.press(screen.getByTestId('manage-data-clear-feed-cache'));
        await answer(true);
        await waitFor(() => expect(mockClear).toHaveBeenCalledTimes(1));
        const queued = useDialogQueue.getState().queue.length;
        fireEvent.press(screen.getByTestId('manage-data-clear-feed-cache'));
        fireEvent.press(screen.getByTestId('manage-data-clear-profile'));
        expect(useDialogQueue.getState().queue).toHaveLength(queued);
        await act(async () => finish());
        await waitFor(() => expect(toastManager.showSuccess).toHaveBeenCalledWith('Feed cache cleared', 'Mera is fetching and scoring your news again.'));
        expect(mockClear).toHaveBeenCalledTimes(1);
    });
});
