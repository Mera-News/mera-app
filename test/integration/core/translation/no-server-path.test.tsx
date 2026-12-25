// No personal text is translated by, or sent to, Mera's server. TranslatableDynamic translates
// facts, notes, topics and story names, so neither it nor the translator may reach a server.
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { render } from '@testing-library/react-native';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { translateTextDetailed } from '@/lib/translation-service';
import { initI18nEn, server, useFakeClock } from '@/test/helpers';

const mockOnPhone = jest.fn(async (): Promise<unknown> => {
    throw new Error('the phone translator failed');
});
jest.mock('expo-translate-text', () => ({
    __esModule: true,
    onTranslateTask: () => mockOnPhone(),
    onPrepareTranslation: () => Promise.resolve(),
}));
jest.mock('react-native-reanimated', () => {
    const { View } = require('react-native');
    return {
        __esModule: true,
        default: { View },
        Easing: require('react-native').Easing,
        useSharedValue: (v: unknown) => ({ value: v }),
        useAnimatedStyle: (fn: () => unknown) => fn(),
        cancelAnimation: () => {},
        withRepeat: (v: unknown) => v,
        withTiming: (v: unknown) => v,
        FadeIn: { duration() { return this; }, reduceMotion() { return this; } },
        FadeOut: { duration() { return this; }, reduceMotion() { return this; } },
        ReduceMotion: { Never: 'never' },
    };
});

// The RN jest preset's host nodes never answer measureInWindow: put every node on screen.
const MockNativeMethods = jest.requireActual('@react-native/jest-preset/jest/MockNativeMethods').default;

const ROOT = path.resolve(__dirname, '../../../..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

describe('static', () => {
    const SERVER = /apollo-client|article-service|account-service|@\/lib\/llm\/|gateway-fetch|headline-titles-link/;

    it.each(['components/custom/TranslatableDynamic.tsx', 'lib/translation-service.ts', 'lib/translation-queue.ts'])(
        '%s imports nothing that reaches a server',
        (file) => {
            const source = read(file);
            const specifiers = [...source.matchAll(/(?:\bfrom\s+|\bimport\s+|\b(?:require|import)\(\s*)['"]([^'"]+)['"]/g)].map((m) => m[1]);
            expect(specifiers.length).toBeGreaterThan(0);
            expect(specifiers.filter((s) => SERVER.test(s))).toEqual([]);
            expect(source).not.toMatch(/\bfetch\(/);
        },
    );

    const sources = (dir: string): string[] =>
        fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
            const file = `${dir}/${e.name}`;
            if (e.isDirectory()) return sources(file);
            return /\.tsx?$/.test(e.name) ? [file] : [];
        });
    const holding = (text: RegExp) => ['app', 'components', 'lib'].flatMap(sources).filter((f) => text.test(read(f)));
    const STORE = 'lib/headline-titles/headline-title-store.ts';
    const LINK = 'lib/headline-titles/headline-titles-link.ts';

    it('only the link writes server titles', () => {
        expect(holding(/\bsetHeadlineTitles\(/).filter((f) => f !== STORE)).toEqual([LINK]);
    });

    it('only the link asks the server for titles', () => {
        expect(holding(/headlineTitles\(articleIds/)).toEqual([LINK]);
    });
});

describe('behaviour', () => {
    beforeAll(initI18nEn);

    it('a fact, a note, a topic and a story name send no request when the phone cannot translate them', async () => {
        useFakeClock('2026-12-25T12:00:00.000Z');
        useAppLanguageStore.setState({ appLanguage: 'de', cache: new Map(), pending: new Set() });
        // German has worked on this phone once, so the component asks. It fails from then on.
        mockOnPhone.mockResolvedValueOnce({ translatedTexts: 'Hallo' });
        await translateTextDetailed('Hello', 'de', { isProbe: true });
        mockOnPhone.mockClear();
        MockNativeMethods.measureInWindow.mockImplementation((cb: (...n: number[]) => void) => cb(0, 100, 300, 20));
        const requests: string[] = [];
        const count = ({ request }: { request: Request }) => void requests.push(request.url);
        server.events.on('request:start', count);

        await render(
            <>
                {['I live in Utrecht', 'Because you follow trams', 'Utrecht tram line', 'Harbour bridge repairs'].map((text) => (
                    <TranslatableDynamic key={text} text={text} />
                ))}
            </>,
        );
        await jest.advanceTimersByTimeAsync(120_000);
        server.events.removeListener('request:start', count);

        expect(mockOnPhone).toHaveBeenCalled();
        expect(requests).toEqual([]);
    });
});
