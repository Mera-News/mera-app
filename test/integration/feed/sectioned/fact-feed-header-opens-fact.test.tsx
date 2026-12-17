// The fact list's header (Sectioned › a section) opens that fact's page; a headline section has no fact,
// so its title stays a plain heading; the onboarding preview has no header. Faked: the section
// snapshots, the fact-page opener and the router (the store and the selector are real).
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

import FactFeedScreen from '@/components/custom/for-you/FactFeedScreen';
import { initI18nEn } from '@/test/helpers';

const mockOpenFactPage = jest.fn();
jest.mock('@/components/custom/facts/open-fact-page', () => ({ openFactPage: (f: unknown) => mockOpenFactPage(f) }));
const mockSnapshots = {
  topics: new Map([['t1', { factId: 'f1', weight: 0.8, highPriority: false, status: 'active' }]]),
  facts: new Map([['f1', { weight: 1, createdAtMs: 100, statement: 'I cycle to work' }]]),
  locations: new Map(),
  factStatements: new Map([['f1', 'I cycle to work']]),
  hasTopics: true,
};
jest.mock('@/components/custom/for-you/use-section-snapshots', () => ({ useSectionSnapshots: () => mockSnapshots }));
jest.mock('expo-router', () => {
  const nav = jest.requireActual('expo-router/react-navigation');
  return {
    __esModule: true,
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
    useRouter: () => ({ push: jest.fn() }),
    usePathname: () => '/',
    useLocalSearchParams: () => ({}),
    useSegments: () => [],
    useFocusEffect: () => {},
    useIsFocused: nav.useIsFocused,
    useNavigation: nav.useNavigation,
    useRoute: nav.useRoute,
  };
});
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));

beforeAll(initI18nEn);
beforeEach(() => mockOpenFactPage.mockClear());

it("a fact's header is one button that opens its fact page", async () => {
  await render(<FactFeedScreen factId="f1" statement="I cycle to work" />);
  const header = screen.getByTestId('fact-feed-open-fact');
  expect(header.props.accessibilityRole).toBe('button');
  expect(header.props.accessibilityLabel).toContain('I cycle to work');
  await fireEvent.press(header);
  expect(mockOpenFactPage).toHaveBeenCalledWith({ id: 'f1', statement: 'I cycle to work' });
});

it("a headline section's title is a plain heading, not a button", async () => {
  await render(<FactFeedScreen factId="headline-global" statement="Top headlines" />);
  expect(screen.getByTestId('fact-feed-title').props.accessibilityRole).toBe('header');
  expect(screen.queryByTestId('fact-feed-open-fact')).toBeNull();
});

it('the onboarding preview has no header to open', async () => {
  await render(<FactFeedScreen factId="f1" statement="I cycle to work" onPreviewPress={() => {}} />);
  expect(screen.queryByTestId('fact-feed-header')).toBeNull();
  expect(screen.queryByTestId('fact-feed-open-fact')).toBeNull();
});
