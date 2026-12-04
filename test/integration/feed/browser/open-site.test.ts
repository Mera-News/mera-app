// openPublisherSite: the system sheet when the native browser is missing, the route when it is there.
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { isBrowserAvailable } from 'mera-news-browser';
import { openPublisherSite, pageNeedsTranslation, resolveBrowserRequest } from '@/lib/browser/open-site';
import { openArticleInAppBrowser } from '@/lib/web-browser-utils';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn(() => Promise.resolve({ type: 'opened' })),
  getCustomTabsSupportingBrowsersAsync: jest.fn(),
  WebBrowserPresentationStyle: { PAGE_SHEET: 'pageSheet' },
}));

const REFERRER = 'utm_source=mera.news&utm_medium=referral';
const available = isBrowserAvailable as jest.Mock;

beforeEach(() => available.mockReturnValue(false));

describe('openPublisherSite', () => {
  it('falls back to the system sheet with the referrer when the native browser is missing', async () => {
    await openPublisherSite({ url: 'https://publisher.com/story' });
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(`https://publisher.com/story?${REFERRER}`, expect.anything());
    expect(router.push).not.toHaveBeenCalled();
  });

  it('refuses a non-https url', async () => {
    await expect(openPublisherSite({ url: 'http://publisher.com/story' })).rejects.toThrow(/non-https/i);
  });

  it('openArticleInAppBrowser delegates to it', async () => {
    await openArticleInAppBrowser('https://publisher.com/story');
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(`https://publisher.com/story?${REFERRER}`, expect.anything());
  });

  it('opens the route with the referrer and resolves when the browser closes', async () => {
    available.mockReturnValue(true);
    let done = false;
    const opened = openPublisherSite({ url: 'https://publisher.com/s', publicationName: 'The Pub', sourceLanguage: 'de', translate: true, purpose: 'subscribe', medium: 'subscription' }).then(() => (done = true));
    const call = (router.push as jest.Mock).mock.calls[0][0];
    expect(call.pathname).toBe('/logged-in/browser');
    expect(call.params).toMatchObject({
      url: 'https://publisher.com/s?utm_source=mera.news&utm_medium=subscription',
      publicationName: 'The Pub',
      sourceLanguage: 'de',
      translate: '1',
      purpose: 'subscribe',
    });
    await Promise.resolve();
    expect(done).toBe(false);
    resolveBrowserRequest(call.params.requestId);
    await opened;
    expect(done).toBe(true);
  });

  it('leaves a third-party url without a referrer when asked', async () => {
    await openPublisherSite({ url: 'https://factcheck.org/x', noReferrer: true });
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('https://factcheck.org/x', expect.anything());
  });
});

describe('pageNeedsTranslation', () => {
  it.each([
    ['de', 'en', true],
    ['en', 'en', false],
    ['en-GB', 'en', false],
    [null, 'en', true],
  ])('%p into %p is %p', (source, app, expected) => {
    useAppLanguageStore.setState({ appLanguage: app });
    expect(pageNeedsTranslation(source)).toBe(expected);
  });
});
