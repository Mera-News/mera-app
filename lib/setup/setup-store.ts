// What setup's host, card and the real screens share: whether it is on, the question, and what the card, the
// dark cover and the glows need. Memory only; the host writes the question to the `onboarding_step` row.
import { create } from 'zustand';

export type SetupStep = 'live' | 'trust' | 'follow' | 'trial' | 'facts' | 'feed' | 'notifications' | 'ending';
/** How strongly a thing is lit: `next` breathes, `marked` also works, `quiet` stands beside the ray. */
export type SetupLevel = 'next' | 'marked' | 'quiet';
/** A place in the window the dark cover leaves open, `r` its corner. */
export type SetupHole = { x: number; y: number; w: number; h: number; r: number; level: SetupLevel | null };
type SetupHandlers = { onContinue: () => void; onBack: () => void; onLeave?: () => void };

interface SetupState {
    userId: string | null;
    /** A run after setup was finished once: it can be left at any question. */
    again: boolean;
    step: SetupStep | null;
    /** By the name of what lies there. */
    holes: Readonly<Record<string, SetupHole>>;
    /** The question whose "tap here to add more" bubble shows. */
    bubble: SetupStep | null;
    asked: boolean;
    /** On a second run, how many the reader had at a question, before this run added any. */
    before: Partial<Record<SetupStep, number>>;
    cardHeight: number;
}

const OFF: SetupState = { userId: null, again: false, step: null, holes: {}, bubble: null, asked: false, before: {}, cardHeight: 0 };
const useStore = create<SetupState>(() => OFF);
let handlers: SetupHandlers | null = null;

export const isSetupOn = (): boolean => useStore.getState().userId !== null;
export const useSetupOn = (): boolean => useStore((s) => s.userId !== null);
/** Null when setup is off, and until the stored question is read. */
export const useSetupStep = (): SetupStep | null => useStore((s) => s.step);
export const setupUserId = (): string | null => useStore.getState().userId;
export const isSetupAgain = (): boolean => useStore.getState().again;
export const useSetupAgain = (): boolean => useStore((s) => s.again);

export function beginSetup(userId: string, again = false): void {
    // Asked again for the same reader, it stays where it is.
    if (setupUserId() !== userId) useStore.setState({ ...OFF, userId, again });
}

/** Also on a wipe or an account switch. */
export function endSetup(): void {
    useStore.setState(OFF);
}

/** The host only. */
export function setSetupStep(step: SetupStep): void {
    // A write that lands after a wipe leaves setup off.
    if (isSetupOn()) useStore.setState({ step, holes: {}, bubble: null, asked: false });
}

/** The host only. */
export const useSetupHoles = (): Readonly<Record<string, SetupHole>> => useStore((s) => s.holes);

/** Something on the screen is the next thing to use: the ray waits. */
export const useSetupNextLit = (): boolean => useStore((s) => Object.values(s.holes).some((h) => h.level === 'next'));

const SIDES = ['x', 'y', 'w', 'h', 'r', 'level'] as const;

/** `name` tells the things of one question apart; null closes the hole. */
export function reportSetupHole(name: string, hole: SetupHole | null): void {
    const { [name]: old, ...rest } = useStore.getState().holes;
    if (hole ? old && SIDES.every((k) => old[k] === hole[k]) : !old) return;
    useStore.setState({ holes: hole ? { ...rest, [name]: hole } : rest });
}

export const useSetupBubble = (): SetupStep | null => useStore((s) => s.bubble);

/** The host shows it; whatever the reader does next takes it away. */
export function setSetupBubble(bubble: SetupStep | null): void {
    if (useStore.getState().bubble !== bubble) useStore.setState({ bubble });
}

export const useSetupAsked = (): boolean => useStore((s) => s.asked);

export function setSetupAsked(asked: boolean): void {
    useStore.setState({ asked });
}

/** The host only, on a second run. The lowest count stays: one taken away and another added is an answer. */
export function noteSetupBefore(step: SetupStep, count: number): void {
    const { before } = useStore.getState();
    if (count < (before[step] ?? Infinity)) useStore.setState({ before: { ...before, [step]: count } });
}

/** What the reader had at this question before this run: nothing on a first run, Infinity until noted. */
export const useSetupBefore = (step: SetupStep | null): number => useStore((s) => (s.again ? ((step && s.before[step]) ?? Infinity) : 0));

/** The room a list leaves under its last line for the card. */
export const useSetupCardRoom = (): number => useStore((s) => (s.userId === null ? 0 : s.cardHeight + 24));

export function reportSetupCardHeight(cardHeight: number): void {
    useStore.setState({ cardHeight });
}

/** The card's Continue: asks once when nothing was added, then goes on. */
export function continueSetup(): void {
    handlers?.onContinue();
}

/** The card's Back: one question back, a sheet closing first, as the edge swipe does. */
export function backSetup(): void {
    handlers?.onBack();
}

/** The card's x, on a second run: out of setup, keeping what was added. */
export function leaveSetup(): void {
    handlers?.onLeave?.();
}

/** The host registers it; null when it unmounts. */
export function setSetupHandlers(next: SetupHandlers | null): void {
    handlers = next;
}
