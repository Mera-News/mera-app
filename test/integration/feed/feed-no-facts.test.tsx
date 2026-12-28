// The Feed with nothing about the reader: it says why it is empty and offers one way on, Profile.
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { FeedNoFacts } from '@/components/custom/for-you/ForYouEmptyState';
import { navigateToPage } from '@/components/custom/nav/navigate-to-page';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/for-you/LoopScene', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/nav/navigate-to-page', () => ({ navigateToPage: jest.fn() }));

beforeAll(initI18nEn);

it('says why there is no news and opens Profile, with nothing else to tap', async () => {
  await render(<FeedNoFacts />);
  expect(screen.getByText("You won't get news here until you create your profile.")).toBeTruthy();
  expect(screen.getAllByRole('button')).toHaveLength(1);

  await fireEvent.press(screen.getByTestId('feed-no-facts-create'));

  expect(navigateToPage).toHaveBeenCalledWith('profile');
});
