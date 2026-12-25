// How the Stories page draws a label before the client has put it into English (a queued
// story_headline job does that, then stamps 'en'): app hi -> pt -> hi shows the Hindi label as
// written in hi and a held translation in pt. Only an 'en' stamp is trusted as a declared source:
// chat-staged labels are stamped with the app language whatever language the model wrote.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import TrackedStoriesScreen from '@/components/custom/tracked-stories/TrackedStoriesScreen';
import { flushTranslationCacheWrites } from '@/lib/database/services/translation-cache-service';
import { trackStory } from '@/lib/database/services/tracked-story-service';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { resetHeadlineTitles, setHeadlineTitles } from '@/lib/headline-titles/headline-title-store';
import { getTranslationQueueStats } from '@/lib/translation-queue';
import { __resetTranslationStateForTests } from '@/lib/translation-service';
import { __resetLanguageModelsForTests, refreshModels } from '@/lib/translation/language-models';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/feed/FeedShortcuts', () => ({ __esModule: true, default: () => null }));
// Trending now fetches headlines and asks Mera; the labels are what is under test.
jest.mock('@/components/custom/onboarding/flow/hot-topics', () => ({ useTrendingNow: () => ({ rows: [], settled: true }), useTrendingThisYear: () => [] }));
jest.mock('expo-device', () => ({ __esModule: true, ...jest.requireActual('expo-device'), isDevice: true }));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = require('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});

// The native ML Kit module is the only fake: it detects these two texts and echoes what it is given.
jest.mock('@/lib/lang-packs', () => ({
    __esModule: true,
    langPackStatus: jest.fn(),
    detectLanguage: async (t: string) => (t.startsWith('Russia') ? 'en' : 'hi'),
    mlkitLanguages: () => ['en', 'pt', 'hi'],
    downloadedModels: async () => ['en', 'pt', 'hi'],
    downloadModel: jest.fn(),
    mlkitTranslate: async (texts: string[]) => texts, // an echo: the real one does that for a wrong source
}));

const HINDI = 'एम्स्टर्डम आवास';
const PORTUGUESE = 'Habitação em Amesterdão';

beforeAll(initI18nEn);
beforeEach(async () => {
    __resetTranslationStateForTests();
    __resetLanguageModelsForTests();
    await refreshModels();
});
afterEach(async () => {
    cleanup();
    await waitFor(() => {
        const q = getTranslationQueueStats();
        expect(q.pending + q.inFlight).toBe(0);
    });
    // cacheTranslation buffers a cache write on a 1.5 s real timer; land it before the worker moves on.
    await flushTranslationCacheWrites();
    useAppLanguageStore.setState({ appLanguage: 'en' });
});

it('an English label stamped with the app language hi is still translated into hi', async () => {
    const ENGLISH = 'Russia Ukraine War';
    const HINDI_TITLE = 'रूस यूक्रेन युद्ध';
    await trackStory({ articleId: 'a2', title: 'Followed from chat', originSurface: 'chat', topicText: 'y', llmHeadline: ENGLISH, labelLanguage: 'hi' });
    useAppLanguageStore.setState({ appLanguage: 'hi' });
    useAppLanguageStore.getState().cacheTranslation(ENGLISH, HINDI_TITLE, { forLanguage: 'hi' });
    await render(<TrackedStoriesScreen />);
    expect(await screen.findByText(HINDI_TITLE)).toBeTruthy();
    expect(screen.queryByText(ENGLISH)).toBeNull();
});

it('hi -> pt -> hi: the Hindi label is shown as written in hi, translated in pt', async () => {
    await trackStory({ articleId: 'a1', title: 'Followed from an article', originSurface: 'detail', topicText: 'x', llmHeadline: HINDI, labelLanguage: 'hi' });
    useAppLanguageStore.setState({ appLanguage: 'pt' });
    // What a translation asked for source hi leaves behind.
    useAppLanguageStore.getState().cacheTranslation(HINDI, PORTUGUESE, { forLanguage: 'pt' });
    await render(<TrackedStoriesScreen />);
    expect(await screen.findByText(PORTUGUESE)).toBeTruthy();

    // A real switch empties the in-memory cache.
    await act(async () => { useAppLanguageStore.setState({ appLanguage: 'hi', cache: new Map() }); });
    expect(await screen.findByText(HINDI)).toBeTruthy();
    expect(screen.queryByText(PORTUGUESE)).toBeNull();
});

it('shows the server title for a followed story\'s latest headline', async () => {
    const articleId = 'a0000000000000000000000a';
    await trackStory({
        articleId,
        title: 'Russia talks resume',
        originSurface: 'detail',
        topicText: 'z',
        llmHeadline: 'Talks',
        labelLanguage: 'en',
        initialSnapshot: { articleId, title: 'Russia talks resume', languageCode: 'en', pubDateMs: Date.now() } as never,
    });
    useAppLanguageStore.setState({ appLanguage: 'pt' });
    setHeadlineTitles('pt', { [articleId]: 'As conversas recomeçam' });
    await render(<TrackedStoriesScreen />);
    expect(await screen.findByText('As conversas recomeçam')).toBeTruthy();
    resetHeadlineTitles();
});
