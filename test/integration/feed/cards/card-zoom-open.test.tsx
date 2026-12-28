// A Feed card or compact row with a zoom href opens through expo-router's Link (Apple's zoom on iOS 18+): a tap runs
// the card's bookkeeping once and navigates once, and a drag still opens nothing (the tap guard).
// Mocked: expo-router's Link, as its asChild contract (the child gets onPress = ours, then the push).
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import ArticleCardBase from '@/components/custom/cards/ArticleCardBase';
import ArticleCompactCardBase from '@/components/custom/cards/ArticleCompactCardBase';
import { beginSetup, endSetup } from '@/lib/setup/setup-store';
import { toastManager } from '@/lib/toast-manager';
import { resetToastQueue, toastApi } from '@/lib/toast/toast-queue';
import { initI18nEn } from '@/test/helpers';
import { toastLines } from '@/test/integration/persona/setup-holes';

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

  describe('in setup', () => {
    const ARTICLE = 'You can read this after setup.';
    beforeEach(() => {
      toastManager.setToastInstance(toastApi);
      beginSetup('user-1');
    });
    afterEach(async () => {
      resetToastQueue();
      await act(async () => endSetup());
    });

    it('a tap says it opens after setup, once however often, and opens nothing', async () => {
      const { onPress, card } = await mount();
      for (const y of [200, 201]) {
        await fireEvent(card, 'pressIn', at(100, y));
        await fireEvent.press(card, at(102, y));
      }
      expect(toastLines()).toEqual([ARTICLE]);
      expect(onPress).not.toHaveBeenCalled();
      expect(mockPush).not.toHaveBeenCalled();
    });

    it('a drag released on it says nothing', async () => {
      const { card } = await mount();
      await fireEvent(card, 'pressIn', at(100, 200));
      await fireEvent.press(card, at(100, 260));
      expect(toastLines()).toEqual([]);
    });

    it('its publication says its own line, and the title and the action row are the card', async () => {
      const onPublicationPress = jest.fn();
      const footer = Card === ArticleCardBase ? { footer: <></> } : {};
      await render(<Card titleEnglish="Budget vote" publicationName="Harbour Daily" onPress={jest.fn()} onPublicationPress={onPublicationPress} {...footer} />);
      await fireEvent.press(screen.getByTestId(/^(meta-publication-button|compact-card-publication)$/, { includeHiddenElements: true }));
      expect(toastLines()).toEqual(['You can open this publication after setup.']);
      expect(onPublicationPress).not.toHaveBeenCalled();
      expect(screen.getByTestId('headline-box').props.style.pointerEvents).toBe('none');
      if (Card === ArticleCardBase) expect(screen.getByTestId('card-footer').props.style.pointerEvents).toBe('none');
    });

    it('a card that opens nothing anyway stays quiet', async () => {
      await render(<Card titleEnglish="Budget vote" testID="card-a" />);
      await fireEvent.press(screen.getByTestId('card-a'));
      expect(toastLines()).toEqual([]);
    });
  });
});

it('in setup the compact row\'s "..." and a long press say it too', async () => {
  toastManager.setToastInstance(toastApi);
  beginSetup('user-1');
  const own = jest.fn();
  await render(<ArticleCompactCardBase titleEnglish="Budget vote" testID="card-a" onPress={own} onLongPress={own} onOverflow={own} />);
  await fireEvent.press(screen.getByTestId('compact-card-more', { includeHiddenElements: true }));
  expect(toastLines()).toEqual(['You can read this after setup.']);
  resetToastQueue();
  await fireEvent(screen.getByTestId('card-a'), 'longPress');
  expect(toastLines()).toEqual(['You can read this after setup.']);
  expect(own).not.toHaveBeenCalled();
  resetToastQueue();
  await act(async () => endSetup());
});
