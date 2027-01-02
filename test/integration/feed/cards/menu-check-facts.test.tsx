// "Check facts" in the article menu, which the cards' long press and the article page both open. It goes
// only while the reader has Mera AI switched off; a reader with no plan keeps it. Mocked: the RN Modal
// spec, reanimated and the safe area.
import React from 'react';
import { Pressable } from 'react-native';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useArticleMenu } from '@/components/custom/cards/use-article-menu';
import type { FeedbackSubject } from '@/components/custom/cards/feedback-subject';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { initI18nEn } from '@/test/helpers';

jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null),
    };
});
jest.mock('react-native-reanimated', () => {
    const actual = jest.requireMock('react-native-reanimated/mock');
    return { ...actual, __esModule: true, default: actual.default ?? actual, useReducedMotion: () => true };
});
jest.mock('react-native-safe-area-context', () => ({
    ...jest.requireActual('react-native-safe-area-context/jest/mock').default,
    useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
    initialWindowMetrics: { insets: { top: 47, bottom: 34, left: 0, right: 0 }, frame: { x: 0, y: 0, width: 390, height: 844 } },
}));

const SUBJECT: FeedbackSubject = {
    origin: 'article',
    surface: 'detail',
    articleId: 'a1',
    title: 'These are the guests today',
    publicationName: 'All In',
    countryCode: 'DEU',
    languageCode: 'de',
};
const check = jest.fn();

function Card() {
    const menu = useArticleMenu({ subject: SUBJECT, onCheckFacts: check });
    return (
        <>
            <Pressable testID="open-menu" onPress={() => menu.open()} />
            {menu.element}
        </>
    );
}

beforeAll(initI18nEn, 60_000);
afterEach(async () => {
    await cleanup();
    useSubscriptionStore.getState().reset();
});

it.each([
    ['a plan', { serverTier: 'individual', aiOff: false }, true],
    ['no plan', { serverTier: 'none', aiOff: false }, true],
    ['a plan and Mera AI switched off', { serverTier: 'individual', aiOff: true }, false],
    ['no plan and Mera AI switched off', { serverTier: 'none', aiOff: true }, false],
] as const)('with %s', async (_who, state, offered) => {
    useSubscriptionStore.setState(state);
    await render(<Card />);
    await act(async () => void fireEvent.press(screen.getByTestId('open-menu')));
    await waitFor(() => expect(screen.getByTestId('card-action-track')).toBeTruthy());
    expect(!!screen.queryByTestId('card-action-fact-check')).toBe(offered);
});
