// "Or follow what's big today": a few everyday topics from the headlines the reader has just seen.
// Headlines are where an extremist example once came from, so what reaches the screen is filtered
// before and after the model, and a doubtful topic is dropped rather than shown.
//
// shortcut: returns nothing until the today-topics unit lands its filter and model call.

/** Topics for the follow chips, in the reader's language; empty when none is safe or Mera is unreachable. */
export function useTodayTopics(
    _country: string | null,
    _headlines: readonly string[],
): { topics: readonly string[]; loading: boolean } {
    return { topics: [], loading: false };
}
