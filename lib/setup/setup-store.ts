// What setup's host, card and the real screens share: whether it is on, the question, and what the card and
// the dimming need. Memory only; the host writes the question to the `onboarding_step` row.
import { create } from 'zustand';

export type SetupStep = 'live' | 'trust' | 'follow' | 'trial' | 'facts' | 'notifications' | 'ending';
export type SetupBand = { top: number; height: number };
type SetupHandlers = { onContinue: () => void; onAdvance: () => void };

interface SetupState {
    userId: string | null;
    step: SetupStep | null;
    band: SetupBand | null;
    asked: boolean;
    cardHeight: number;
}

const OFF: SetupState = { userId: null, step: null, band: null, asked: false, cardHeight: 0 };
const useStore = create<SetupState>(() => OFF);
let handlers: SetupHandlers | null = null;

export const isSetupOn = (): boolean => useStore.getState().userId !== null;
export const useSetupOn = (): boolean => useStore((s) => s.userId !== null);
/** Null when setup is off, and until the stored question is read. */
export const useSetupStep = (): SetupStep | null => useStore((s) => s.step);
export const setupUserId = (): string | null => useStore.getState().userId;

export function beginSetup(userId: string): void {
    // Asked again for the same reader, it stays where it is.
    if (setupUserId() !== userId) useStore.setState({ ...OFF, userId });
}

/** Also on a wipe or an account switch. */
export function endSetup(): void {
    useStore.setState(OFF);
}

/** The host only. */
export function setSetupStep(step: SetupStep): void {
    // A write that lands after a wipe leaves setup off.
    if (isSetupOn()) useStore.setState({ step, band: null, asked: false });
}

/** The host only; null means no dimming. */
export const useSetupBand = (): SetupBand | null => useStore((s) => s.band);

export function reportSetupBand(band: SetupBand | null): void {
    const old = useStore.getState().band;
    if (old?.top !== band?.top || old?.height !== band?.height) useStore.setState({ band });
}

export const useSetupAsked = (): boolean => useStore((s) => s.asked);

export function setSetupAsked(asked: boolean): void {
    useStore.setState({ asked });
}

/** The room a list leaves under its last line for the card. */
export const useSetupCardRoom = (): number => useStore((s) => (s.userId === null ? 0 : s.cardHeight + 24));

export function reportSetupCardHeight(cardHeight: number): void {
    useStore.setState({ cardHeight });
}

/** The card's Continue: asks once when nothing was added, then goes on. */
export function continueSetup(): void {
    handlers?.onContinue();
}

/** Goes on without asking (the reminder's Save). */
export function advanceSetup(): void {
    handlers?.onAdvance();
}

/** The host registers both; null when it unmounts. */
export function setSetupHandlers(next: SetupHandlers | null): void {
    handlers = next;
}
