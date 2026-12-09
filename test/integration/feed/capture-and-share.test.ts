// captureAndShare at its native edge. expo-file-system 58's `File.copy` is ASYNC
// (`copySync` is the sync one), and expo-sharing refuses a path that is not a
// readable file yet ("You don't have access to the provided file", MERA-APP-AK).
// The fakes keep both behaviours: the copy lands a tick later, and shareAsync
// rejects a file that is not there.

const mockFiles = new Set<string>();
const mockShared: string[] = [];

jest.mock('expo-file-system', () => {
  const join = (parts: (string | { uri: string })[]) =>
    parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = join(parts);
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    delete() {
      mockFiles.delete(this.uri);
    }
    copy(dest: { uri: string }): Promise<void> {
      const src = this.uri;
      return new Promise((resolve, reject) =>
        setTimeout(() => {
          if (!mockFiles.has(src)) return reject(new Error('source missing'));
          mockFiles.add(dest.uri);
          resolve();
        }, 0),
      );
    }
  }
  return { File, Paths: { cache: { uri: 'file:///cache' } } };
});
jest.mock('expo-sharing', () => ({
  isAvailableAsync: async () => true,
  shareAsync: async (uri: string) => {
    if (!mockFiles.has(uri)) throw new Error("Calling the 'shareAsync' function has failed\n→ Caused by: You don't have access to the provided file");
    mockShared.push(uri);
  },
}));
jest.mock('expo-haptics', () => ({
  notificationAsync: async () => {},
  NotificationFeedbackType: { Success: 'success' },
}));
jest.mock('react-native-view-shot', () => ({
  captureRef: async () => {
    mockFiles.add('file:///tmp/shot.png');
    return '/tmp/shot.png'; // a bare path, as on device
  },
}));

import { captureAndShare } from '@/components/custom/share-stats/capture-and-share';

beforeEach(() => {
  mockFiles.clear();
  mockShared.length = 0;
});

it('shares the card once the copy has landed', async () => {
  const result = await captureAndShare({
    ref: { current: null },
    hostWidth: 360,
    hostHeight: 640,
    dialogTitle: 'Share',
    fileName: 'mera-reading-stats-1.png',
  });

  expect(result).toEqual({ status: 'shared' });
  expect(mockShared).toEqual(['file:///cache/mera-reading-stats-1.png']);
  // Nothing captured outlives the share.
  expect(mockFiles.has('file:///cache/mera-reading-stats-1.png')).toBe(false);
});
