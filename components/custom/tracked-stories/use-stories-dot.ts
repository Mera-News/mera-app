// The Stories tab's dot: something new in a followed story, or one never
// opened (a dot, never a count). Drawn by the tab layout.

import { useEffect, useState } from 'react';

import { useStoriesUnopened } from './use-stories-unopened';

/** Lazy, so the tab shell's graph never loads the SQLite singleton at import. */
function trackedService(): typeof import('@/lib/database/services/tracked-story-service') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@/lib/database/services/tracked-story-service');
}

export function useStoriesDot(): boolean {
  const [unseen, setUnseen] = useState(0);
  const unopened = useStoriesUnopened();
  useEffect(() => {
    const sub = trackedService()
      .observeUnseenTotal()
      .subscribe({ next: setUnseen, error: () => setUnseen(0) });
    return () => sub.unsubscribe();
  }, []);
  return unseen > 0 || unopened;
}
