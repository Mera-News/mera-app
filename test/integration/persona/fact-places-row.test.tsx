/** The fact page's About row at its component seam: chips, remove, Anywhere, and the country picker. */
import { fireEvent, render, screen } from '@testing-library/react-native';
import i18n from 'i18next';
import React from 'react';
import { FactPlacesRow } from '@/components/custom/facts/FactPlacesRow';
import { setFactPlaces } from '@/lib/database/services/fact-service';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/lib/database/services/fact-service', () => ({ setFactPlaces: jest.fn().mockResolvedValue({ applied: true }) }));

// The kit sheet is a Modal plus Reanimated motion; the seam here is what the picker puts in it.
const sheetProps: { avoidKeyboard?: boolean }[] = [];
jest.mock('@/components/ui/bottom-sheet', () => ({
    BottomSheet: ({ open, children, ...rest }: { open: boolean; children: React.ReactNode; avoidKeyboard?: boolean }) => {
        sheetProps.push(rest);
        return open ? <>{children}</> : null;
    },
}));

const fact = (places: string[]) => ({ statement: 'Follows Bhopal news', metadata: { places } });
const mount = (places: string[]) => render(<FactPlacesRow factId="f1" fact={fact(places)} />);

beforeAll(initI18nEn);
beforeEach(() => jest.mocked(setFactPlaces).mockClear());

describe('FactPlacesRow', () => {
    it('heads the chips Places: the places the news for this fact comes from', async () => {
        const screen = await mount(['IN']);
        expect(screen.getByText('Places')).toBeTruthy();
        expect(screen.queryByText('About')).toBeNull();
    });

    it('shows one chip per place, labelled with the place name', async () => {
        await mount(['IN|Madhya Pradesh|Bhopal']);
        expect(screen.getByText('Bhopal')).toBeTruthy();
        expect(screen.getByLabelText('Bhopal, Madhya Pradesh, India')).toBeTruthy();
    });

    it('reads places out in the app language', async () => {
        await i18n.changeLanguage('de');
        try {
            await mount(['NL', 'IN|Madhya Pradesh|Bhopal', 'GLOBAL']);
            expect(screen.getByText('Niederlande')).toBeTruthy();
            expect(screen.getByLabelText('Bhopal, Madhya Pradesh, Indien')).toBeTruthy();
            expect(screen.queryByLabelText(/anywhere in the world/)).toBeNull();
        } finally {
            await i18n.changeLanguage('en');
        }
    });

    it('removes a chip with its x, as the user', async () => {
        await mount(['IN|Madhya Pradesh|Bhopal', 'FR']);
        await fireEvent.press(screen.getByTestId('fact-place-remove-1'));
        expect(setFactPlaces).toHaveBeenCalledWith('f1', ['IN|Madhya Pradesh|Bhopal'], 'user');
    });

    it('Anywhere writes GLOBAL and is hidden once the fact is Anywhere', async () => {
        const view = await mount(['FR']);
        await fireEvent.press(screen.getByTestId('fact-place-anywhere'));
        expect(setFactPlaces).toHaveBeenCalledWith('f1', ['GLOBAL'], 'user');
        await view.rerender(<FactPlacesRow factId="f1" fact={fact(['GLOBAL'])} />);
        expect(screen.queryByTestId('fact-place-anywhere')).toBeNull();
    });

    it('the picker rides above the keyboard, so its search is never covered', async () => {
        await mount(['IN']);
        expect(sheetProps.at(-1)?.avoidKeyboard).toBe(true);
    });

    it('a picked country joins the places and replaces GLOBAL', async () => {
        await mount(['GLOBAL']);
        await fireEvent.press(screen.getByTestId('fact-place-add'));
        await fireEvent.changeText(screen.getByTestId('country-picker-search'), 'Fran');
        await fireEvent.press(screen.getByTestId('country-pick-FR'));
        expect(setFactPlaces).toHaveBeenCalledWith('f1', ['FR'], 'user');
    });
});
