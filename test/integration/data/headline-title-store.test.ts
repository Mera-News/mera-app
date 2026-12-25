// Server headline titles on the phone: saved in translation_cache under the article id, one language
// in memory at a time.
import {
    getHeadlineTitle,
    hydrateHeadlineTitles,
    resetHeadlineTitles,
    setHeadlineTitles,
} from '@/lib/headline-titles/headline-title-store';
import { setSetting } from '@/lib/database/services/setting-service';
import {
    __resetTranslationCacheBufferForTests,
    flushTranslationCacheWrites,
} from '@/lib/database/services/translation-cache-service';
import { hydrateAllStores } from '@/lib/database/hydrate-stores';
import { clearAllStores } from '@/lib/stores';
import { translationCacheKey, useAppLanguageStore } from '@/lib/stores/app-language-store';

const A = 'a0000000000000000000000a';
const B = 'b0000000000000000000000b';

async function speak(language: string): Promise<void> {
    useAppLanguageStore.setState({ appLanguage: language, cache: new Map() });
    await setSetting('app_language', language);
}

/** Memory goes, the database stays. */
async function restart(): Promise<void> {
    await flushTranslationCacheWrites();
    resetHeadlineTitles();
    await hydrateHeadlineTitles();
}

beforeEach(async () => {
    __resetTranslationCacheBufferForTests();
    resetHeadlineTitles();
    await speak('de');
});

it('saves a title and loads it back after a restart', async () => {
    setHeadlineTitles('de', { [A]: 'Brücke offen' });
    expect(getHeadlineTitle(A)).toBe('Brücke offen');

    await restart();

    expect(getHeadlineTitle(A)).toBe('Brücke offen');
});

it('clears at once on a language change and loads the new language', async () => {
    await speak('fr');
    setHeadlineTitles('fr', { [A]: 'Pont ouvert' });
    await speak('de');
    setHeadlineTitles('de', { [A]: 'Brücke offen' });
    await flushTranslationCacheWrites();

    useAppLanguageStore.setState({ appLanguage: 'fr' });
    expect(getHeadlineTitle(A)).toBeUndefined();

    await setSetting('app_language', 'fr');
    await hydrateHeadlineTitles();
    expect(getHeadlineTitle(A)).toBe('Pont ouvert');
});

it('drops a load that finishes after another language change', async () => {
    setHeadlineTitles('de', { [A]: 'Brücke offen' });
    await flushTranslationCacheWrites();
    resetHeadlineTitles();

    const late = hydrateHeadlineTitles();
    useAppLanguageStore.setState({ appLanguage: 'fr' });
    await late;

    expect(getHeadlineTitle(A)).toBeUndefined();
});

it('ignores a title for another language, a bad id and an empty title', () => {
    setHeadlineTitles('fr', { [A]: 'Pont ouvert' });
    setHeadlineTitles('de', { 'I live in Utrecht': 'x', [B]: '  ' });

    expect(getHeadlineTitle(A)).toBeUndefined();
    expect(getHeadlineTitle('I live in Utrecht')).toBeUndefined();
    expect(getHeadlineTitle(B)).toBeUndefined();
});

it('keeps 6,000 titles, the oldest out first', () => {
    const id = (n: number) => n.toString(16).padStart(24, '0');
    setHeadlineTitles('de', Object.fromEntries(Array.from({ length: 6001 }, (_, n) => [id(n), 't'])));

    expect(getHeadlineTitle(id(0))).toBeUndefined();
    expect(getHeadlineTitle(id(1))).toBe('t');
    expect(getHeadlineTitle(id(6000))).toBe('t');
});

it('is empty after a reset', () => {
    setHeadlineTitles('de', { [A]: 'Brücke offen' });
    resetHeadlineTitles();

    expect(getHeadlineTitle(A)).toBeUndefined();
});

it('never shows a text translation as a title, nor a title under a text', async () => {
    useAppLanguageStore.getState().cacheTranslation(A, 'eine Notiz', { forLanguage: 'de', source: 'en' });
    setHeadlineTitles('de', { [B]: 'Brücke offen' });
    await restart();

    expect(getHeadlineTitle(A)).toBeUndefined();

    useAppLanguageStore.setState({ cache: new Map() });
    await useAppLanguageStore.getState().hydrateTranslationCache('de');
    const { cache } = useAppLanguageStore.getState();
    expect(cache.get(translationCacheKey(A, 'en'))).toBe('eine Notiz');
    expect([...cache.values()]).not.toContain('Brücke offen');
});

it('keeps the stored titles when an answer lands before they are loaded', async () => {
    setHeadlineTitles('de', { [A]: 'Brücke offen' });
    await flushTranslationCacheWrites();
    resetHeadlineTitles();

    const late = hydrateHeadlineTitles();
    setHeadlineTitles('de', { [B]: 'Tram fährt' });
    await late;

    expect(getHeadlineTitle(A)).toBe('Brücke offen');
    expect(getHeadlineTitle(B)).toBe('Tram fährt');
});

it('is loaded by the app at start and emptied with the account', async () => {
    setHeadlineTitles('de', { [A]: 'Brücke offen' });
    await flushTranslationCacheWrites();
    resetHeadlineTitles();

    await hydrateAllStores();
    expect(getHeadlineTitle(A)).toBe('Brücke offen');

    await clearAllStores();
    expect(getHeadlineTitle(A)).toBeUndefined();
});
