// The shared clocks of the app's moving marks. A clock runs only while something that may move
// holds it: the last release pauses it where it is and the next first hold resumes from there, so
// everything on screen is in phase and a remount never restarts a loop. Created lazily: suites that
// mock reanimated only meet `makeMutable` when a moving mark mounts.
import { createContext, useEffect } from 'react';
import {
    cancelAnimation,
    Easing,
    makeMutable,
    withRepeat,
    withSequence,
    withTiming,
    type SharedValue,
} from 'react-native-reanimated';

export interface Clock {
    value: SharedValue<number> | null;
    users: number;
    start: (value: SharedValue<number>) => void;
}

/** Holds the clock while `on`; returns its shared value. */
export function useClock(clock: Clock, initial: number, on: boolean): SharedValue<number> {
    if (!clock.value) clock.value = makeMutable(initial);
    const value = clock.value;
    useEffect(() => {
        if (!on) return;
        clock.users += 1;
        if (clock.users === 1) clock.start(value);
        return () => {
            clock.users -= 1;
            if (clock.users === 0) cancelAnimation(value);
        };
    }, [clock, value, on]);
    return value;
}

/** One loop of every state glyph (two inside it) and of the fact card's bar. */
export const WORK_MS = 3200;

const workClock: Clock = {
    value: null,
    users: 0,
    start: (v) => {
        v.value = withSequence(
            withTiming(1, { duration: (1 - v.value) * WORK_MS, easing: Easing.linear }),
            withRepeat(
                withSequence(
                    withTiming(0, { duration: 0 }),
                    withTiming(1, { duration: WORK_MS, easing: Easing.linear }),
                ),
                -1,
            ),
        );
    },
};

/** 0 to 1, over and over. */
export const useWorkClock = (on: boolean) => useClock(workClock, 0, on);

/** The id of the row a glyph is drawn in, under a list that reports what is on screen (the Feed): the
 *  glyph moves only while that id is there. Null elsewhere: a mounted glyph moves. */
export const RowContext = createContext<string | null>(null);

let rows: SharedValue<readonly string[] | null> | null = null;

/** The ids on screen in the reporting list; null before the first report. */
export function rowsOnScreen(): SharedValue<readonly string[] | null> {
    rows ??= makeMutable<readonly string[] | null>(null);
    return rows;
}
