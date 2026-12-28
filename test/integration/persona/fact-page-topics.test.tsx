// The fact page says what Suggest more did and which line a fact with no topics gets. The real
// screen and hook, faked at the data edges.
import { act, fireEvent, render } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import FactPage from '@/components/custom/facts/FactPage';
import { toastManager } from '@/lib/toast-manager';
import { initI18nEn } from '@/test/helpers';
import { openChoiceMenu } from '@/test/integration/feed/nav/choice-menu-support';

const mockGenerate = jest.fn();
const mockRelease = jest.fn();
const mockRetry = jest.fn();
const mockTap = jest.fn();
const mockSetLevel = jest.fn();
const mockSetAuto = jest.fn((..._a: unknown[]) => Promise.resolve());
jest.mock('@/lib/chat-session/fact-removal', () => ({ removeFactFromTap: (...a: unknown[]) => mockTap(...a) }));
let mockAutoDelete = true;
let mockFact: Record<string, unknown> | null = null;
let mockTopics: Record<string, unknown>[] = [];

jest.mock('@/lib/database/services/topic-planning-service', () => ({
    generateMoreAndWait: (...a: unknown[]) => mockGenerate(...a),
    holdFactOnScreen: () => mockRelease,
    promisesRemoval: (fact: never) => mockAutoDelete && jest.requireActual('@/lib/database/services/fact-service').isRemovableEmptyFact(fact),
}));
jest.mock('@/lib/chat-tools/tool-handlers', () => ({ retryTopicGeneration: (...a: unknown[]) => mockRetry(...a) }));
jest.mock('@/lib/database/services/fact-service', () => ({
    ...jest.requireActual('@/lib/database/services/fact-service'),
    observeFact: () => require('rxjs').of(mockFact),
    observeFacts: () => require('rxjs').of([]),
    setFactFeedLevel: (...a: unknown[]) => mockSetLevel(...a),
    setFactTopicsAuto: (...a: unknown[]) => mockSetAuto(...a),
}));
jest.mock('@/lib/database/services/topic-service', () => ({
    ...jest.requireActual('@/lib/database/services/topic-service'),
    observeByFact: () => require('rxjs').of(mockTopics),
}));
jest.mock('@/lib/database/services/topic-decline-service', () => ({
    ...jest.requireActual('@/lib/database/services/topic-decline-service'),
    listDeclinedTopics: () => require('rxjs').of([]),
}));
jest.mock('@/components/custom/for-you/use-section-snapshots', () => ({ useSectionSnapshots: () => null }));
jest.mock('@/components/custom/feed/use-session-geo-context', () => ({
    useSessionGeoLanguageContext: () => ({}),
    withLiveMutes: (held: unknown) => held,
}));
jest.mock('@/lib/user-context/user-geo-language-context', () => ({ useUserGeoLanguageContext: () => ({}) }));
jest.mock('@/lib/hooks/use-open-suggestion', () => ({ useOpenSuggestion: () => jest.fn(), useMarkSuggestionOpened: () => jest.fn() }));
jest.mock('@/lib/stores/selectors', () => ({ ...jest.requireActual('@/lib/stores/selectors'), useForYouSuggestions: () => [], useForYouLastProcessingRunFinishedAt: () => null }));
jest.mock('@/components/custom/MeraLogo', () => () => null);
// The preset cannot load RN's Modal.
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = require('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('@/components/ui/bottom-sheet', () => ({ BottomSheet: () => null }));
jest.mock('@/components/ui/confirm-dialog', () => ({ ConfirmDialog: () => null }));
jest.mock('@/components/custom/facts/AddTopicModal', () => () => null);
jest.mock('@/components/custom/facts/FactPlacesRow', () => ({ FactPlacesRow: () => null }));
jest.mock('@/components/custom/facts/FactEndRow', () => ({
    ...jest.requireActual('@/components/custom/facts/FactEndRow'),
    FactEndRow: () => null,
}));
jest.mock('@/components/custom/facts/FactStartRow', () => ({ FactStartRow: () => null }));
jest.mock('@/components/custom/for-you/ForYouEmptyState', () => {
    const { Text } = require('react-native');
    return function EmptyState({ body }: { body: string }) {
        return <Text testID="fact-topics-empty">{body}</Text>;
    };
});

beforeAll(initI18nEn);
beforeEach(() => {
    jest.clearAllMocks();
    mockAutoDelete = true;
    mockTopics = [];
    mockFact = { id: 'f1', statement: 's', metadata: { topics_empty_since: 1 }, weight: null, topicsStatus: 'done' };
    jest.spyOn(toastManager, 'showInfo').mockImplementation(() => {});
    jest.spyOn(toastManager, 'showError').mockImplementation(() => {});
});

const open = async (tab: 'articles' | 'topics' | 'config' = 'topics') => {
    const view = await render(
        <GestureHandlerRootView>
            <FactPage factId="f1" statement="s" />
        </GestureHandlerRootView>,
    );
    await act(async () => {});
    await act(async () => { fireEvent.press(view.getByTestId(`fact-tabs-${tab}`)); });
    return view;
};
const emptyText = (view: Awaited<ReturnType<typeof open>>) => view.getByTestId('fact-topics-empty').props.children;

describe('a fact with no topics', () => {
    it('says Mera may remove a removable fact, and offers Find topics', async () => {
        const view = await open();
        expect(emptyText(view)).toMatch(/remove this fact/);
        expect(view.getByText('Find topics')).toBeTruthy();
    });

    it('promises nothing while removal is off', async () => {
        mockAutoDelete = false;
        const view = await open();
        expect(emptyText(view)).toBe('Saved. No topics to add right now.');
    });

    it('gives a guarded fact the plain line', async () => {
        mockFact = { ...mockFact, metadata: { topics_empty_since: 1, news_stopped: true } };
        const view = await open();
        expect(emptyText(view)).toBe('Saved. No topics to add right now.');
    });

    it('on an error says only that, with a visible Retry, never the saved line beside it', async () => {
        mockFact = { ...mockFact, metadata: {}, topicsStatus: 'error' };
        const view = await open();
        expect(emptyText(view)).toBe('');
        expect(view.getByTestId('fact-topics-retry').props.accessibilityLabel).toBe("Couldn't find topics. Retry");
        expect(view.getByText("Couldn't find topics. Retry")).toBeTruthy();
        await act(async () => { fireEvent.press(view.getByTestId('fact-topics-retry')); });
        expect(mockRetry).toHaveBeenCalledWith('f1', 's');
    });
});

describe('a fact waiting for its start day', () => {
    beforeEach(() => {
        mockTopics = [{ id: 't1', text: 'Rio carnival', status: 'active', weight: 1 }];
    });

    it('says when its stories start, not how many there are, and still lists its topics', async () => {
        mockFact = { ...mockFact, metadata: { starts_at: ['2099-01-12'] } };
        const view = await open('articles');
        expect(view.getByTestId('fact-reach').props.children).toBe('Stories start on January 12, 2099');
        await act(async () => { fireEvent.press(view.getByTestId('fact-tabs-topics')); });
        expect(view.getByText('Rio carnival')).toBeTruthy();
        expect(view.queryByText(/^0 stories/)).toBeNull();
    });

    it('counts stories again once the day is here', async () => {
        mockFact = { ...mockFact, metadata: { starts_at: ['2026-01-12'] } };
        const view = await open('articles');
        expect(view.queryByTestId('fact-reach')).toBeNull();
    });
});

describe('Suggest more', () => {
    beforeEach(() => {
        mockTopics = [{ id: 't1', text: 'Topic', status: 'active', weight: 1 }];
    });

    it.each([
        [{ mode: 'inline', added: 2 }, 'Added 2 topics'],
        [{ mode: 'inline', added: 1 }, 'Added 1 topic'],
        [{ mode: 'queued', added: 0 }, 'Nothing new to add right now'],
    ])('%j is a plain toast and an announcement', async (out, line) => {
        const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
        mockGenerate.mockResolvedValue(out);
        const view = await open();
        await act(async () => { fireEvent.press(view.getByTestId('fact-suggest-more')); });
        expect(toastManager.showInfo).toHaveBeenCalledWith(line);
        expect(toastManager.showError).not.toHaveBeenCalled();
        expect(announce).toHaveBeenCalledWith(line);
    });

    it('a failure is the error toast, and the control is back', async () => {
        mockGenerate.mockResolvedValue({ mode: 'skipped', added: 0 });
        const view = await open();
        await act(async () => { fireEvent.press(view.getByTestId('fact-suggest-more')); });
        expect(toastManager.showError).toHaveBeenCalledWith(expect.any(String), "Couldn't find topics. Try again.");
        expect(view.getByTestId('fact-suggest-more')).toBeTruthy();
    });

    it('swaps the control for the working state while running', async () => {
        mockGenerate.mockReturnValue(new Promise(() => {}));
        const view = await open();
        await act(async () => { fireEvent.press(view.getByTestId('fact-suggest-more')); });
        expect(view.queryByTestId('fact-suggest-more')).toBeNull();
        expect(view.getByTestId('fact-suggesting')).toBeTruthy();
    });
});

describe('Show me', () => {
    const chip = (view: Awaited<ReturnType<typeof open>>) => view.getByTestId('fact-feed-level-toggle').props.accessibilityLabel;
    async function pick(view: Awaited<ReturnType<typeof open>>, level: string) {
        await openChoiceMenu('fact-feed-level', ['low', 'medium', 'high']);
        await act(async () => { fireEvent.press(view.getByTestId(`fact-feed-level-${level}`)); });
    }

    it('is All for a fact with no level, and Medium and up writes medium', async () => {
        mockSetLevel.mockResolvedValue(undefined);
        const view = await open('config');
        expect(chip(view)).toBe('Show me: All');
        await pick(view, 'medium');
        expect(mockSetLevel).toHaveBeenCalledWith('f1', 'medium');
        expect(chip(view)).toBe('Show me: Medium and up');
    });

    it('reads a stored level, and All writes low', async () => {
        mockSetLevel.mockResolvedValue(undefined);
        mockFact = { ...mockFact, metadata: { topics_empty_since: 1, feed_level: 'high' } };
        const view = await open('config');
        expect(chip(view)).toBe('Show me: High and up');
        expect(mockSetLevel).not.toHaveBeenCalled();
        await pick(view, 'low');
        expect(mockSetLevel).toHaveBeenCalledWith('f1', 'low');
    });

    it('a refused write puts the row back on All', async () => {
        mockSetLevel.mockRejectedValue(new Error('write failed'));
        const view = await open('config');
        await pick(view, 'medium');
        expect(mockSetLevel).toHaveBeenCalledWith('f1', 'medium');
        expect(chip(view)).toBe('Show me: All');
    });
});

describe('a fact waiting on the reader', () => {
    beforeEach(() => {
        mockFact = { id: 'f1', statement: '30 year old male', metadata: { topics_ask_removal: true }, weight: null, topicsStatus: 'done' };
    });

    it('shows the button naming the fact, in place of Find topics, and a tap removes it', async () => {
        mockTap.mockResolvedValue(true);
        const view = await open();
        const button = view.getByTestId('fact-see-what-to-save');
        expect(button.props.accessibilityLabel).toBe('See what to save instead of "30 year old male"');
        expect(view.queryByTestId('fact-suggest-more')).toBeNull();
        await act(async () => { fireEvent.press(button); });
        expect(mockTap).toHaveBeenCalledWith('f1', '30 year old male');
    });
});

describe('Mera manages topics', () => {
    it('is on when the fact says nothing, and turning it off writes the switch for that fact', async () => {
        const view = await open();
        expect(view.getByText('Mera manages topics')).toBeTruthy();
        expect(view.getByTestId('fact-topics-auto').props.value).toBe(true);
        await act(async () => { fireEvent(view.getByTestId('fact-topics-auto'), 'valueChange', false); });
        expect(mockSetAuto).toHaveBeenCalledWith('f1', false);
    });

    it('shows off for a fact the reader manages, and turning it on writes on', async () => {
        mockFact = { ...mockFact, metadata: { topics_auto: false } };
        const view = await open();
        expect(view.getByTestId('fact-topics-auto').props.value).toBe(false);
        await act(async () => { fireEvent(view.getByTestId('fact-topics-auto'), 'valueChange', true); });
        expect(mockSetAuto).toHaveBeenCalledWith('f1', true);
    });

    it('a refused write (paired, pod unreachable) tells the reader instead of failing silently', async () => {
        mockSetAuto.mockRejectedValueOnce(new Error('pod unreachable'));
        const view = await open();
        await act(async () => { fireEvent(view.getByTestId('fact-topics-auto'), 'valueChange', false); });
        expect(toastManager.showInfo).toHaveBeenCalledWith("Couldn't save that. Try again.");
    });
});
