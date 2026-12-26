// The For you tab's Feed / Profile switch: the small centred track, an icon before each name.
import { render } from '@testing-library/react-native';
import React from 'react';

import FeedPages from '@/components/custom/feed/FeedPages';
import { initI18nEn } from '@/test/helpers';

const mockTabPages = jest.fn((_props: Record<string, unknown>) => null);
jest.mock('@/components/custom/nav/TabPages', () => ({ __esModule: true, default: (p: Record<string, unknown>) => mockTabPages(p) }));
jest.mock('@/lib/subscription/use-mera-ai', () => ({ useMeraAi: () => 'on' }));
jest.mock('expo-router', () => ({ ...jest.requireActual('expo-router/react-navigation'), router: {}, useIsFocused: () => true }));

beforeAll(initI18nEn);

it('is the centred track, not the full-width one, with the two icons', async () => {
    await render(<FeedPages />);
    const props = mockTabPages.mock.calls[mockTabPages.mock.calls.length - 1][0];
    expect(props.fullWidth).toBeFalsy();
    expect((props.pages as { id: string; icon: string }[]).map((p) => [p.id, p.icon])).toEqual([
        ['feed', 'newspaper'],
        ['profile', 'person-outline'],
    ]);
});
