// The page-language downloads: the first-launch stage, Settings > Browser > Page languages and the
// Settings row. The language-models module is the faked edge (a real store with scripted codes).
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import React from 'react';
import BrowserSettingsScreen from '@/components/custom/config-mera/BrowserSettingsScreen';
import PageLanguagesScreen from '@/components/custom/config-mera/PageLanguagesScreen';
import PageLanguagesStage from '@/components/custom/auth/first-launch/PageLanguagesStage';
import { initI18nEn } from '@/test/helpers';
import { fakeLanguageModelsModule, fakeModels } from './fake-language-models';

jest.mock('@/lib/translation/language-models', () => require('./fake-language-models').fakeLanguageModelsModule());
jest.mock('mera-news-browser', () => ({ wipeAll: jest.fn(), capabilities: () => ({ siteContainers: true }) }));

beforeAll(initI18nEn);
beforeEach(() => fakeModels.reset());

describe('first-launch page languages stage', () => {
    it('Download all starts every download once and moves on', async () => {
        const onContinue = jest.fn();
        await render(<PageLanguagesStage onContinue={onContinue} />);
        expect(screen.getByText('Mera News translates every site on your phone.')).toBeTruthy();
        expect(screen.getByText('The first time you open a page in a new language, that language downloads once.')).toBeTruthy();
        expect(screen.getByText(/^Download all languages · .*150/)).toBeTruthy();
        await fireEvent.press(screen.getByTestId('auth-page-languages-all'));
        expect(fakeModels.getAllModels).toHaveBeenCalledTimes(1);
        expect(onContinue).toHaveBeenCalledTimes(1);
    });

    it('Continue moves on without downloading', async () => {
        const onContinue = jest.fn();
        await render(<PageLanguagesStage onContinue={onContinue} />);
        await fireEvent.press(screen.getByTestId('auth-page-languages-continue'));
        expect(fakeModels.getAllModels).not.toHaveBeenCalled();
        expect(onContinue).toHaveBeenCalledTimes(1);
    });

    it('zh-TW on iOS reads the Apple line and has no Download all', async () => {
        fakeModels.mlKit = false;
        await render(<PageLanguagesStage onContinue={jest.fn()} />);
        expect(screen.getByText(/your phone asks to download it once/)).toBeTruthy();
        expect(screen.queryByTestId('auth-page-languages-all')).toBeNull();
        expect(screen.getByTestId('auth-page-languages-continue')).toBeTruthy();
    });

    it('hides Download all when every model is already on the phone', async () => {
        fakeModels.reset({ nl: 'onPhone', en: 'onPhone', de: 'onPhone', fr: 'onPhone', zh: 'onPhone' });
        await render(<PageLanguagesStage onContinue={jest.fn()} />);
        expect(screen.queryByTestId('auth-page-languages-all')).toBeNull();
    });
});

describe('Settings > Browser > Page languages', () => {
    it('lists on-phone first, with no delete on required models, and deletes and gets', async () => {
        fakeModels.reset({ nl: 'onPhone', en: 'onPhone', de: 'onPhone', fr: 'getting', zh: 'missing' });
        await render(<PageLanguagesScreen onBack={() => {}} />);
        expect(screen.getByText('Pages in these languages translate on this phone.')).toBeTruthy();
        expect(screen.getAllByText('On this phone')).toHaveLength(3);
        expect(screen.queryByTestId('page-language-delete-nl')).toBeNull();
        expect(screen.queryByTestId('page-language-delete-en')).toBeNull();
        expect(within(screen.getByTestId('page-language-fr')).getByText('Getting…')).toBeTruthy();

        await fireEvent.press(screen.getByTestId('page-language-delete-de'));
        expect(fakeModels.deleteModel).toHaveBeenCalledWith('de');

        await fireEvent.press(screen.getByTestId('page-language-get-zh'));
        expect(fakeModels.getModel).toHaveBeenCalledWith('zh', { urgent: true });
        expect(screen.getByTestId('page-language-get-zh').props.accessibilityLabel).toBe('Get 简体中文');

        await fireEvent.press(screen.getByTestId('page-languages-all'));
        expect(fakeModels.getAllModels).toHaveBeenCalledTimes(1);
    });

    it('hides Download all when nothing is missing', async () => {
        fakeModels.reset({ nl: 'onPhone', en: 'onPhone', de: 'onPhone', fr: 'onPhone', zh: 'onPhone' });
        await render(<PageLanguagesScreen onBack={() => {}} />);
        expect(screen.queryByTestId('page-languages-all')).toBeNull();
    });
});

describe('Settings > Browser row', () => {
    it('opens Page languages, and is hidden for zh-TW on iOS', async () => {
        const first = await render(<BrowserSettingsScreen onBack={() => {}} />);
        await fireEvent.press(screen.getByTestId('browser-page-languages'));
        expect(router.push).toHaveBeenCalledWith('/logged-in/app_container/you/page-languages');
        first.unmount();

        fakeModels.mlKit = false;
        await render(<BrowserSettingsScreen onBack={() => {}} />);
        expect(screen.queryByTestId('browser-page-languages')).toBeNull();
    });

    it('is hidden on a build without ML Kit', async () => {
        fakeModels.available = false;
        await render(<BrowserSettingsScreen onBack={() => {}} />);
        expect(screen.queryByTestId('browser-page-languages')).toBeNull();
    });
});
