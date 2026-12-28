// How many times this process has wiped the database. unsafeResetDatabase() keeps a live query's
// old records and never sends it another one, so a hook that can outlive a wipe takes this as a
// dependency and reads or subscribes again.
import { create } from 'zustand';

export const useWipeEpoch = create(() => 0);

export const noteWipe = (): void => useWipeEpoch.setState((n) => n + 1, true);
