// A payment handoff can kill the app: the next cold start reopens the page once, in the same container.
import { router } from 'expo-router';
import { isBrowserAvailable, sweep } from 'mera-news-browser';
import { resumeOnBoot, saveResume, loadResume, resetSweepForTest, sweepOnBoot } from '@/lib/browser/browser-state';
import { setSetting } from '@/lib/database/services/setting-service';
import { resolveBrowserRequest } from '@/lib/browser/open-site';
import { BROWSER_RESUME_KEY } from '@/lib/browser/site-keep';

const NOW = 1_800_000_000_000;
const record = (at: number) => ({ url: 'https://pub.com/pay?x=1', siteKey: 'pub.com', publicationName: 'The Pub', at });

beforeEach(() => (isBrowserAvailable as jest.Mock).mockReturnValue(true));
// A page still open within a second would read as a double tap in the next test.
afterEach(() => (router.push as jest.Mock).mock.calls.forEach(([a]) => resolveBrowserRequest(a.params?.requestId)));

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

  it('reopens a subscribe page with its purpose, so it takes the same site container', async () => {
    await saveResume({ ...record(NOW - 60_000), purpose: 'subscribe' });
    expect(await loadResume()).toEqual(expect.objectContaining({ purpose: 'subscribe' }));
    await resumeOnBoot(NOW);
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/logged-in/browser',
      params: expect.objectContaining({ purpose: 'subscribe' }),
    });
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

describe('sweepOnBoot', () => {
  const sweepWith = async (at: number) => {
    resetSweepForTest();
    (sweep as jest.Mock).mockClear();
    await saveResume(record(at));
    await sweepOnBoot(NOW);
    return (sweep as jest.Mock).mock.calls[0][0] as string[];
  };

  it('spares the site of a resume record under 30 minutes old', async () => {
    expect(await sweepWith(NOW - 5 * 60_000)).toEqual(['pub.com']);
  });

  it('sweeps a stale record\'s site', async () => {
    expect(await sweepWith(NOW - 31 * 60_000)).toEqual([]);
  });
});
