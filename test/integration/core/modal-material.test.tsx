// ModalMaterial is a flat modalBase fill on both platforms.
import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import ModalMaterial from '@/components/custom/ModalMaterial';
import { COLORS } from '@/lib/theme/tokens';

const original = Platform.OS;
afterEach(() => {
    Platform.OS = original;
});

describe('ModalMaterial', () => {
    it.each(['ios', 'android'] as const)('%s paints a flat modalBase with no children', async (os) => {
        Platform.OS = os;
        await render(<ModalMaterial scheme="dark" />);
        const root = screen.toJSON() as any;
        const style = StyleSheet.flatten(root.props.style);
        expect(style.backgroundColor).toBe(COLORS.dark.modalBase);
        expect(style.experimental_backgroundImage).toBeUndefined();
        expect(root.children ?? []).toHaveLength(0);
    });

    it('light scheme uses the light modalBase', async () => {
        await render(<ModalMaterial scheme="light" />);
        const style = StyleSheet.flatten((screen.toJSON() as any).props.style);
        expect(style.backgroundColor).toBe(COLORS.light.modalBase);
    });
});
