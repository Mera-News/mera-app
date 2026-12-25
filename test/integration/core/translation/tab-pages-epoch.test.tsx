// TabPages and the translation queue: a page change the READER makes (swipe or pill) drops the
// queued translations, like a route change; a page set in code (mount, restore, deep link, page
// request) drops nothing. usePageActive tells a node whether its page is the visible one. The pager,
// header and native/animation edges are faked; TabPages and the queue are real.
import { act, render } from '@testing-library/react-native';
import React from 'react';

import TabPages from '@/components/custom/nav/TabPages';
import { usePageActive, usePageActiveSource } from '@/components/custom/nav/page-active';
import { resetPendingPage, setPendingPage } from '@/components/custom/nav/navigate-to-page';
import {
    __resetTranslationQueueForTests,
    enqueueTranslationTask,
    getTranslationEpoch,
    isDropped,
} from '@/lib/translation-queue';
import logger from '@/lib/logger';

jest.mock('expo-router', () => ({
    useIsFocused: () => true,
    useNavigation: () => ({ isFocused: () => true }),
    useRoute: () => ({ key: 'library-1' }),
}));
jest.mock('@/lib/hooks/use-collapsible-header', () => ({
    useCollapsibleHeader: () => ({
        scrollHandler: () => {},
        headerStyle: {},
        onHeaderLayout: () => {},
        headerHeight: 0,
        reveal: () => {},
        resetScrollOrigin: () => {},
        hidden: { value: false },
    }),
}));
jest.mock('react-native-reanimated', () => {
    const { View } = require('react-native');
    return { __esModule: true, default: { View }, useAnimatedScrollHandler: () => () => {}, makeMutable: (v: unknown) => ({ value: v }) };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/lib/haptics', () => ({ hapticSelection: jest.fn() }));
jest.mock('@/lib/motion-gate', () => ({ useMotionAllowed: () => false }));
jest.mock('@/components/custom/nav/PageStrip', () => ({
    __esModule: true,
    default: () => null,
    HEADER_BOTTOM_PAD: 0,
    HEADER_SIDE_PAD: 0,
    HEADER_TOP_PAD: 0,
}));
let mockSwipeTo: (i: number) => void = () => {};
jest.mock('@/components/custom/nav/PagePager', () => ({
    __esModule: true,
    default: ({ count, index, renderPanel, onIndexChange }: {
        count: number;
        index: number;
        renderPanel: (i: number, a: boolean) => React.ReactNode;
        onIndexChange: (i: number) => void;
    }) => {
        const { View } = require('react-native');
        mockSwipeTo = onIndexChange;
        return <View>{Array.from({ length: count }, (_, i) => <View key={i}>{renderPanel(i, i === index)}</View>)}</View>;
    },
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

const seen: Record<string, boolean> = {};
const sourceRenders: Record<string, number> = {};
const sources: Record<string, unknown> = {};
// Memoized with no props: only a context VALUE change can re-render it.
const SourceOnly = React.memo(function SourceOnly({ id }: { id: string }) {
    sources[id] = usePageActiveSource();
    sourceRenders[id] = (sourceRenders[id] ?? 0) + 1;
    return null;
});
function Page({ id }: { id: string }) {
    seen[id] = usePageActive();
    return <SourceOnly id={id} />;
}

const pages = [
    { id: 'saved', label: 'Saved' },
    { id: 'checks', label: 'Checks' },
] as never;

const renderTabs = () =>
    render(<TabPages tab="library" pages={pages} renderPage={({ pageId }) => <Page id={pageId} />} />);

beforeEach(() => {
    __resetTranslationQueueForTests();
    resetPendingPage();
});

describe('TabPages and the translation epoch', () => {
    it('drops nothing on mount', async () => {
        const before = getTranslationEpoch();
        await renderTabs();
        expect(getTranslationEpoch()).toBe(before);
    });

    it('drops the queued translations when the reader swipes to another page', async () => {
        await renderTabs();
        // Occupy the slot so the next item stays queued.
        void enqueueTranslationTask(() => new Promise(() => {}));
        const queued = enqueueTranslationTask(async () => 'never');
        const before = getTranslationEpoch();

        await act(() => mockSwipeTo(1));

        expect(getTranslationEpoch()).toBe(before + 1);
        expect(isDropped(await queued)).toBe(true);
    });

    it('drops nothing for a page set in code (a page request)', async () => {
        await renderTabs();
        const before = getTranslationEpoch();
        await act(() => setPendingPage('checks' as never));
        expect(seen.checks).toBe(true);
        expect(getTranslationEpoch()).toBe(before);
    });
});

describe('a town page', () => {
    it('is never named in the reason a swipe to it gives the queue', async () => {
        const said = jest.spyOn(logger, 'debug');
        await render(
            <TabPages tab="library" pages={[pages[0], { id: 'place:NL|overijssel|deventer', label: 'Deventer' }] as never} renderPage={() => null} />,
        );
        void enqueueTranslationTask(() => new Promise(() => {}));
        void enqueueTranslationTask(async () => 'never');
        await act(() => mockSwipeTo(1));
        expect(said).toHaveBeenCalled();
        expect(JSON.stringify(said.mock.calls)).not.toMatch(/deventer/i);
    });
});

describe('usePageActive', () => {
    it('is true for the visible page only, and true outside TabPages', async () => {
        await renderTabs();
        expect(seen).toMatchObject({ saved: true, checks: false });
        await act(() => mockSwipeTo(1));
        expect(seen).toMatchObject({ saved: false, checks: true });

        await render(<Page id="loose" />);
        expect(seen.loose).toBe(true);
        const loose = sources.loose as { isActive(): boolean };
        expect(loose.isActive()).toBe(true);
    });

    it('a page switch never re-renders a consumer that only holds the source', async () => {
        await renderTabs();
        const renders = { ...sourceRenders };
        const savedSource = sources.saved as { isActive(): boolean };
        expect(savedSource.isActive()).toBe(true);

        await act(() => mockSwipeTo(1));
        expect(sourceRenders).toEqual(renders);
        expect(sources.saved).toBe(savedSource);
        expect(savedSource.isActive()).toBe(false);
        expect((sources.checks as { isActive(): boolean }).isActive()).toBe(true);

        const heard = jest.fn();
        const unsubscribe = (sources.saved as { subscribe(l: () => void): () => void }).subscribe(heard);
        await act(() => mockSwipeTo(0));
        expect(heard).toHaveBeenCalled();
        unsubscribe();
    });
});
