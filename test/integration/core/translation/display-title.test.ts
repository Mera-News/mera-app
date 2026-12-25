// The one title rule, with the server's title: original in the app language, then the server's, then today's rules.
import { pickDisplayTitle } from '@/lib/translation/display-title';

const pick = (o: Partial<Parameters<typeof pickDisplayTitle>[0]>) =>
    pickDisplayTitle({ titleEnglish: 'English', titleOriginal: 'Original', originalLanguage: 'nl', appLanguage: 'de', serverTitle: 'Server', ...o });

it('takes the server title for a foreign original, as text already in the app language', () => {
    expect(pick({})).toEqual({ text: 'Server', originalText: 'Original', originalLanguage: 'nl', textLanguage: 'de' });
});

it('keeps an original whose language has the same base as the app language', () => {
    expect(pick({ originalLanguage: 'de-AT' })?.text).toBe('Original');
    expect(pick({ originalLanguage: 'zh-Hant', appLanguage: 'zh-Hans' })?.text).toBe('Original');
});

it('takes the server title over an English original in a German app, and over an original of unknown language', () => {
    expect(pick({ originalLanguage: 'en' })?.text).toBe('Server');
    expect(pick({ originalLanguage: null })?.text).toBe('Server');
});

it('is today\'s rule without a server title', () => {
    expect(pick({ serverTitle: undefined })).toEqual({ text: 'English', textLanguage: 'en' });
    expect(pick({ serverTitle: null, originalLanguage: 'en' })?.text).toBe('Original');
});
