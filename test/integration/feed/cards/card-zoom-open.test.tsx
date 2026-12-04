// A Feed card or compact row with a zoom href opens through expo-router's Link (Apple's zoom on iOS 18+): a tap runs
// the card's bookkeeping once and navigates once, and a drag still opens nothing (the tap guard).
// Mocked: expo-router's Link, as its asChild contract (the child gets onPress = ours, then the push).
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import ArticleCardBase from '@/components/custom/cards/ArticleCardBase';
import ArticleCompactCardBase from '@/components/custom/cards/ArticleCompactCardBase';
import { initI18nEn } from '@/test/helpers';

const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const R = jest.requireActual('react');
  const Link = ({ href, onPress, children }: { href: unknown; onPress?: (e: unknown) => void; children: React.ReactElement }) =>
    R.cloneElement(R.Children.only(children), {
      onPress: (e: unknown) => {
        onPress?.(e);
        mockPush(href);
      },
    });
  // Slot: hands every prop down to its one child.
  Link.AppleZoom = ({ children, ...rest }: { children: React.ReactElement }) => R.cloneElement(children, rest);
  const nav = jest.requireActual('expo-router/react-navigation');
  return {
    __esModule: true,
    Link,
    router: { push: mockPush },
    useRouter: () => ({ push: mockPush }),
    usePathname: () => '/',
    useLocalSearchParams: () => ({}),
    useSegments: () => [],
    useFocusEffect: () => {},
    useIsFocused: nav.useIsFocused,
    useNavigation: nav.useNavigation,
    useRoute: nav.useRoute,
  };
});

beforeAll(initI18nEn);
beforeEach(() => mockPush.mockClear());

const HREF = { pathname: '/logged-in/suggestion-detail' as const, params: { articleSuggestionId: 'sug-1' } };
const at = (x: number, y: number) => ({ nativeEvent: { pageX: x, pageY: y } });

const CARDS = [
  ['large card', ArticleCardBase],
  ['compact row', ArticleCompactCardBase],
] as const;

describe.each(CARDS)('%s', (_name, Card) => {
  async function mount() {
    const onPress = jest.fn();
    await render(
      <Card titleEnglish="Cabinet falls after the budget vote" publicationName="Harbour Daily" testID="card-a" onPress={onPress} zoomHref={HREF} />,
    );
    return { onPress, card: screen.getByTestId('card-a') };
  }

  it('a tap runs the bookkeeping once and navigates once, to the zoom href', async () => {
    const { onPress, card } = await mount();
    await fireEvent(card, 'pressIn', at(100, 200));
    await fireEvent.press(card, at(102, 203));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith(HREF);
  });

  it('a sideways drag released on the card opens nothing', async () => {
    const { onPress, card } = await mount();
    await fireEvent(card, 'pressIn', at(100, 200));
    await fireEvent.press(card, at(160, 200));
    expect(onPress).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });
});
