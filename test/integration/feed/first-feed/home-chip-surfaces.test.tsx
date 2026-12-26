// The home chip on the Feed's zero-fact card (D21).
import { render, screen } from '@testing-library/react-native';
import React from 'react';
import { FeedNoFacts } from '@/components/custom/for-you/ForYouEmptyState';
import { initI18nEn } from '@/test/helpers';

jest.mock('expo-localization', () => ({ getLocales: () => [{ regionCode: 'NL', languageTag: 'en-NL' }] }));
jest.mock('@/components/custom/feed/FeedShortcuts', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));

beforeAll(initI18nEn);

it('FeedNoFacts offers the chip with its hint', async () => {
  await render(<FeedNoFacts />);
  expect(await screen.findByTestId('home-country-chip')).toBeTruthy();
  expect(screen.getByText('Tell Mera where you live to start your feed.')).toBeTruthy();
  expect(screen.getByText('I live in the Netherlands')).toBeTruthy();
});
