// Which server title a headline shows, and when it may change under the reader.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { AccessibilityInfo, Dimensions, type ViewInstance } from 'react-native';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useHeadlineExpected, useHeadlineTitle } from './headline-title-store';

interface Shown {
    key: string;
    title?: string;
    swapped: boolean;
    minHeight?: number;
}

/**
 * `hold`: the title stored at the first render, for as long as the text is mounted.
 * `swap`: a title that lands later may replace the phone's translation, once, and never above the reader.
 * `titleRef` is the title's box ('swap' only).
 */
export function useShownHeadline(
    articleId: string | null | undefined,
    mode: 'swap' | 'hold',
    titleRef?: RefObject<ViewInstance | null>,
): { title?: string; swapped: boolean; minHeight?: number } {
    const stored = useHeadlineTitle(articleId);
    const language = useAppLanguage();
    const key = `${articleId}:${language}`;
    const [held, setHeld] = useState<Shown>(() => ({ key, title: stored, swapped: false }));
    let shown = held;
    if (held.key !== key) {
        shown = { key, title: stored, swapped: false };
        setHeld(shown);
    }
    const waiting = mode === 'swap' && shown.title === undefined && stored !== undefined;
    /** The key whose late title was already judged: a text left as it is stays. */
    const judged = useRef<string | null>(null);

    useEffect(() => {
        if (!waiting || judged.current === key) return;
        let live = true;
        const take = (swapped: boolean, minHeight?: number) => setHeld({ key, title: stored, swapped, minHeight });
        void AccessibilityInfo.isScreenReaderEnabled().then((screenReader) => {
            if (!live) return;
            judged.current = key;
            if (screenReader) return;
            const box = titleRef?.current;
            if (!box) return take(false);
            box.measureInWindow((x, y, width, height) => {
                if (!live) return;
                const screen = Dimensions.get('window');
                if (!width || !height || x + width <= 0 || x >= screen.width) return take(false);
                if (y + height <= 0) return;
                if (y >= screen.height) return take(false);
                take(true, height);
            });
        });
        return () => {
            live = false;
        };
    }, [waiting, key, stored, titleRef]);

    return shown;
}

/**
 * The translate glyph beside a card's headline: 'improving' while the phone's translation shows and a
 * server title is on its way, 'done' on a server title or once that wait is over, else none.
 */
export function useTitleGlyph(
    articleId: string | null | undefined,
    serverShown: boolean,
    phoneShown: boolean,
): 'improving' | 'done' | null {
    const expected = useHeadlineExpected(articleId);
    const language = useAppLanguage();
    const key = `${articleId}:${language}`;
    const [waited, setWaited] = useState<string | null>(null);
    if (expected && waited !== key) setWaited(key);
    if (serverShown) return 'done';
    if (!phoneShown) return null;
    if (expected) return 'improving';
    return waited === key ? 'done' : null;
}
