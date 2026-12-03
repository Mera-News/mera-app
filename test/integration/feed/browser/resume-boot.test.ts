// A payment handoff can kill the app: the next cold start reopens the page once, in the same container.
import { router } from 'expo-router';
import { isBrowserAvailable } from 'mera-news-browser';
import { resumeOnBoot, saveResume, loadResume } from '@/lib/browser/browser-state';
import { setSetting } from '@/lib/database/services/setting-service';
import { BROWSER_RESUME_KEY } from '@/lib/browser/site-keep';

const NOW = 1_800_000_000_000;
const record = (at: number) => ({ url: 'https://pub.com/pay?x=1', siteKey: 'pub.com', publicationName: 'The Pub', at });

beforeEach(() => (isBrowserAvailable as jest.Mock).mockReturnValue(true));

describe('resumeOnBoot', () => {
  it('reopens a fresh record once with its publication, and clears it', async () => {
    await saveResume(record(NOW - 5 * 60_000));
    expect(await resumeOnBoot(NOW)).toBe(true);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/logged-in/browser',
      params: expect.objectContaining({ url: 'https://pub.com/pay?x=1', publicationName: 'The Pub' }),
    });
    expect(await loadResume()).toBeNull();
    expect(await resumeOnBoot(NOW)).toBe(false);
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('only clears a record older than 30 minutes', async () => {
    await saveResume(record(NOW - 31 * 60_000));
    expect(await resumeOnBoot(NOW)).toBe(false);
    expect(router.push).not.toHaveBeenCalled();
    expect(await loadResume()).toBeNull();
  });

  it('ignores garbage', async () => {
    await setSetting(BROWSER_RESUME_KEY, '{not json');
    expect(await resumeOnBoot(NOW)).toBe(false);
    await setSetting(BROWSER_RESUME_KEY, JSON.stringify({ url: 5 }));
    expect(await resumeOnBoot(NOW)).toBe(false);
    expect(router.push).not.toHaveBeenCalled();
  });
});
