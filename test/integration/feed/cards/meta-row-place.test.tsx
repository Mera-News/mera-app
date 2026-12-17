// A card's place (city, else region, from the article's geo tags) sits in the meta
// row's end slot beside the flag, trims before age, flag or language do, and is
// read as part of the card root's label.
import { render, screen, within } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';

import { ArticleMetaRow } from '@/components/custom/ArticleMetaRow';
import { placeOf } from '@/components/custom/article-meta-strings';
import ArticleCardBase from '@/components/custom/cards/ArticleCardBase';
import ArticleCompactCardBase from '@/components/custom/cards/ArticleCompactCardBase';
import { initI18nEn } from '@/test/helpers';

jest.mock('react-native-reanimated', () => {
    const { View } = require('react-native');
    const { useRef } = require('react');
    return {
        __esModule: true,
        default: { View },
        Easing: require('react-native').Easing,
        useSharedValue: (v: unknown) => useRef({ value: v }).current,
        useAnimatedStyle: (fn: () => unknown) => fn(),
        useReducedMotion: () => false,
        cancelAnimation: () => {},
        withRepeat: (v: unknown) => v,
        withTiming: (v: unknown) => v,
        withSpring: (v: unknown) => v,
        withSequence: (v: unknown) => v,
        withDelay: (_d: unknown, v: unknown) => v,
        interpolate: () => 0,
        runOnJS: (f: unknown) => f,
    };
});

beforeAll(initI18nEn);

const HOUR_AGO = () => new Date(Date.now() - 3600_000).toISOString();

describe('placeOf', () => {
    it('takes the first city in title case, else the region, trimmed', () => {
        expect(placeOf([{ city: ' new delhi ', region: 'Delhi' }])).toBe('New Delhi');
        expect(placeOf([{ region: '  gujarat ' }, { city: 'rajkot' }])).toBe('Gujarat');
        expect(placeOf([{ region: 'tamil nadu' }])).toBe('Tamil Nadu');
        expect(placeOf([{ city: '  ', region: null }, { city: 'rajkot' }])).toBe('Rajkot');
        expect(placeOf([])).toBeNull();
        expect(placeOf(null)).toBeNull();
    });
});

describe.each([
    ['card with publication', { publicationName: 'Times of India' }],
    ['compact with chip', { leadingAccessory: <Text>chip</Text> }],
    ['compact without chip', {}],
] as const)('%s', (_name, extra) => {
    it('draws the place in the end slot, before the flag, on one trimming line', async () => {
        await render(
            <ArticleMetaRow variant="card" pubDate={HOUR_AGO()} languageCode="en" countryCode="IN" place="Rajkot" {...extra} />,
        );
        const end = screen.getByTestId('meta-place').parent!;
        const place = within(end).getByText('Rajkot');
        expect(place.props.numberOfLines).toBe(1);
        const order = (n: any): string[] =>
            [n.props?.testID, ...(n.children ?? []).flatMap((c: any) => (typeof c === 'object' ? order(c) : []))].filter(Boolean);
        const ids = order(screen.getByTestId('meta-row'));
        expect(ids.indexOf('meta-place')).toBeGreaterThan(-1);
        expect(ids.indexOf('meta-place')).toBeLessThan(ids.indexOf('meta-flag'));
        expect(ids.indexOf('meta-flag')).toBeLessThan(ids.indexOf('meta-language-slot'));
    });
});

it('draws nothing for no place', async () => {
    await render(<ArticleMetaRow variant="card" pubDate={HOUR_AGO()} languageCode="en" countryCode="IN" publicationName="X" />);
    expect(screen.queryByTestId('meta-place')).toBeNull();
});

it('both card bases read the place in their root label', async () => {
    const card = { titleEnglish: 'Water cuts announced', publicationName: 'Times of India', place: 'Rajkot' };
    const big = await render(<ArticleCardBase {...card} testID="card-a" footer={<></>} />);
    expect(big.getByLabelText(/Times of India, .*Rajkot/)).toBeTruthy();
    const compact = await render(<ArticleCompactCardBase {...card} testID="card-b" />);
    expect(compact.getByLabelText(/Times of India, .*Rajkot/)).toBeTruthy();
});
