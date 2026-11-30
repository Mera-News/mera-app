// Where the disclaimer's Mera mark stood, so the screens between sign-in and onboarding (the launch
// gate, the onboarding route's loading states) hold the mark still in the same place and the hand-off
// reads as one mark (owner). Set only in this process, by the first-launch disclaimer.
export interface MarkSpot {
    /** Top-left, in window coordinates. */
    x: number;
    y: number;
    size: number;
}

let last: MarkSpot | null = null;

export function rememberMarkSpot(spot: MarkSpot): void {
    last = spot;
}

/** Set once the disclaimer's mark has stood in this process: the reader is still onboarding. */
export function lastMarkSpot(): MarkSpot | null {
    return last;
}

/** Onboarding is over: no later gate holds the onboarding mark. */
export function forgetMarkSpot(): void {
    last = null;
}
