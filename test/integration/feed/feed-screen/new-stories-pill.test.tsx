// The pill over the Feed: shown while stories are held, one tap re-sorts them in.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import NewStoriesPill from '@/components/custom/feed/NewStoriesPill';
import { initI18nEn } from '@/test/helpers';

beforeAll(initI18nEn);

describe('NewStoriesPill', () => {
  it('shows the count with its accessibility label', async () => {
    await render(<NewStoriesPill count={2} onPress={jest.fn()} top={100} />);
    expect(screen.getByText('2 new stories')).toBeTruthy();
    expect(screen.getByLabelText('Show 2 new stories')).toBeTruthy();
  });

  it('calls onPress on a tap', async () => {
    const onPress = jest.fn();
    await render(<NewStoriesPill count={2} onPress={onPress} top={100} />);
    await fireEvent.press(screen.getByTestId('feed-new-stories-pill'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is gone at zero', async () => {
    const { rerender } = await render(<NewStoriesPill count={2} onPress={jest.fn()} top={100} />);
    await rerender(<NewStoriesPill count={0} onPress={jest.fn()} top={100} />);
    await waitFor(() => expect(screen.queryByTestId('feed-new-stories-pill')).toBeNull());
  });
});
