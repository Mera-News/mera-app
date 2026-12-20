// Free (Mera AI off) keeps the way to delete what Mera stored: Settings > Your data > Clear profile.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import ManageDataScreen from '@/components/custom/config-mera/ManageDataScreen';
import { addFact, getFacts } from '@/lib/database/services/fact-service';
import { settleDialog, useDialogQueue } from '@/lib/dialog';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/config-mera/clear-feed-cache', () => ({ clearFeedCacheAndResync: jest.fn(async () => undefined) }));
jest.mock('@/components/custom/config-mera/DataMeterCard', () => () => null);
jest.mock('@/components/custom/config-mera/WhatMeraKeepsCard', () => () => null);

beforeAll(initI18nEn);

it('Clear profile is reachable on Free and deletes the stored facts', async () => {
    useSubscriptionStore.setState({ serverTier: 'none' });
    await addFact('I work as a nurse');
    expect(await getFacts()).toHaveLength(1);
    await render(<ManageDataScreen />);

    fireEvent.press(screen.getByTestId('manage-data-clear-profile'));
    await act(async () => settleDialog(useDialogQueue.getState().queue[0].id, true));
    await waitFor(async () => expect(await getFacts()).toHaveLength(0));
});
