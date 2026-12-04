// Settings > Feed algorithm: the automatic-insert switch writes the one `feed_algo` settings row
// and shows the stored choice. The in-memory DB is the real settings service.
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import React from 'react';
import FeedAlgorithmScreen from '@/components/custom/config-mera/FeedAlgorithmScreen';
import { resetFeedViewPrefs, setFeedAlgo } from '@/components/custom/feed/feed-view-prefs';
import { getSetting } from '@/lib/database/services/setting-service';
import { parseFeedAlgo } from '@/lib/feed-ordering/feed-algo';
import { initI18nEn } from '@/test/helpers';

beforeAll(initI18nEn);
beforeEach(() => resetFeedViewPrefs());

const stored = async () => parseFeedAlgo(await getSetting('feed_algo'));

it('automatic insert is on by default, and the only choice', async () => {
  const { getByTestId, getByText, queryByTestId } = await render(<FeedAlgorithmScreen onBack={() => {}} />);
  expect(getByText('Feed algorithm')).toBeTruthy();
  expect(getByText('Add new stories as they arrive')).toBeTruthy();
  expect(getByTestId('feed-algorithm-auto').props.value).toBe(true);
  expect(queryByTestId('feed-algorithm-keep')).toBeNull();
});

it('the switch writes autoInsert into the row', async () => {
  const { getByTestId } = await render(<FeedAlgorithmScreen onBack={() => {}} />);
  fireEvent(getByTestId('feed-algorithm-auto'), 'valueChange', false);
  await waitFor(async () => expect(await stored()).toEqual({ autoInsert: false }));
  expect(getByTestId('feed-algorithm-auto').props.value).toBe(false);
});

it('reflects a stored choice', async () => {
  setFeedAlgo({ autoInsert: false });
  const { getByTestId } = await render(<FeedAlgorithmScreen onBack={() => {}} />);
  expect(getByTestId('feed-algorithm-auto').props.value).toBe(false);
});
