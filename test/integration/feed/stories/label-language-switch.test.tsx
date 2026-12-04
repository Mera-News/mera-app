// A followed story's label keeps the language it was written in: app hi -> pt -> hi shows the
// Hindi label as written in hi, the Portuguese text in pt, and asks in pt for source 'hi'.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import TrackedStoriesScreen from '@/components/custom/tracked-stories/TrackedStoriesScreen';
import { trackStory } from '@/lib/database/services/tracked-story-service';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { getTranslationQueueStats } from '@/lib/translation-queue';
import { initI18nEn } from '@/test/helpers';

jest.mock('@/components/custom/feed/FeedShortcuts', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = require('react-native');
    return { __esModule: true, default: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) => (visible ? <View>{children}</View> : null) };
});

const HINDI = 'एम्स्टर्डम आवास';
const PORTUGUESE = 'Habitação em Amesterdão';

beforeAll(initI18nEn);
afterEach(async () => {
    cleanup();
    await waitFor(() => {
        const q = getTranslationQueueStats();
        expect(q.pending + q.inFlight).toBe(0);
    });
    useAppLanguageStore.setState({ appLanguage: 'en' });
});

it('hi -> pt -> hi: the Hindi label is shown as written in hi, translated from hi in pt', async () => {
    await trackStory({ articleId: 'a1', title: 'Followed from an article', originSurface: 'detail', topicText: 'x', llmHeadline: HINDI, labelLanguage: 'hi' });
    useAppLanguageStore.setState({ appLanguage: 'pt' });
    // What a translation asked for source hi leaves behind.
    useAppLanguageStore.getState().cacheTranslation(HINDI, PORTUGUESE, { forLanguage: 'pt', source: 'hi' });
    await render(<TrackedStoriesScreen />);
    expect(await screen.findByText(PORTUGUESE)).toBeTruthy();

    await act(async () => useAppLanguageStore.setState({ appLanguage: 'hi' }));
    expect(await screen.findByText(HINDI)).toBeTruthy();
    expect(screen.queryByText(PORTUGUESE)).toBeNull();
});
