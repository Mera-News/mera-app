// After Done: one question per newly followed publication, the next only once the last sheet is gone.
// Yes records Subscribed, No a decline, a dismissal nothing.
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { initI18nEn } from '@/test/helpers';

const mockAdd = jest.fn(async () => {});
const mockDecline = jest.fn(async () => {});
jest.mock('@/components/custom/publication-preferences/use-subscriptions', () => ({
    useSubscriptions: () => ({ addSubscription: mockAdd, declineSubscription: mockDecline }),
}));
// The sheet's frame: shows while visible; closing reports onClosed at once (the real one waits for the slide).
jest.mock('@/components/custom/sheets/TallSheet', () => {
    const R = jest.requireActual('react');
    const { View, Pressable, Text } = jest.requireActual('react-native');
    function TallSheet({ visible, onClose, onClosed, footer, testID, children }: any) {
        const was = R.useRef(visible);
        R.useEffect(() => {
            if (was.current && !visible) onClosed?.();
            was.current = visible;
        }, [visible, onClosed]);
        if (!visible) return null;
        return R.createElement(
            View,
            { testID },
            children,
            footer,
            R.createElement(Pressable, { testID: 'scrim', onPress: onClose }, R.createElement(Text, null, 'x')),
        );
    }
    function SheetButton({ label, onPress, testID }: any) {
        return R.createElement(Pressable, { onPress, testID }, R.createElement(Text, null, label));
    }
    return { __esModule: true, default: TallSheet, SheetButton };
});

import SubscribeAskSheet from '@/components/custom/explore/SubscribeAskSheet';

beforeAll(initI18nEn);
beforeEach(() => jest.clearAllMocks());

const QUEUE = [
    { pub: { publisherId: 'p1', rawName: 'Der Spiegel', countryCode: 'DEU' }, label: 'Der Spiegel' },
    { pub: { publisherId: 'p2', rawName: 'NOS', countryCode: 'NLD' }, label: 'NOS' },
    { pub: { publisherId: 'p3', rawName: 'Le Monde', countryCode: 'FRA' }, label: 'Le Monde' },
];

it('asks about each in turn: Yes subscribes, No declines, a dismissal writes nothing', async () => {
    const onDone = jest.fn();
    await render(<SubscribeAskSheet queue={QUEUE} onDone={onDone} />);
    expect(screen.getByText('Do you subscribe to Der Spiegel?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('explore-subscribe-ask-yes'));
    expect(mockAdd).toHaveBeenCalledWith(expect.objectContaining({ publisherId: 'p1', publisherName: 'Der Spiegel', countryCode: 'DEU' }));

    expect(await screen.findByText('Do you subscribe to NOS?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('explore-subscribe-ask-no'));
    expect(mockDecline).toHaveBeenCalledWith(expect.objectContaining({ publisherId: 'p2' }));

    expect(await screen.findByText('Do you subscribe to Le Monde?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('scrim'));
    expect(mockAdd).toHaveBeenCalledTimes(1);
    expect(mockDecline).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
});
