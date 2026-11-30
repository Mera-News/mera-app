import type { ThemeColors } from '@/lib/theme/tokens';

/**
 * The flat chat-card look, shared by every card in this folder. Each card spreads
 * these into its own themedStyles and keeps its own padding and gap.
 */
export function chatCardStyles(c: ThemeColors) {
  return {
    card: { backgroundColor: 'transparent', borderRadius: 14, borderWidth: 1, borderColor: c.line },
    // A settled, applied, followed or resolved card.
    cardDone: { backgroundColor: c.surface, borderColor: c.surface },
    buttonPrimary: { backgroundColor: c.accent },
    primaryLabel: { color: c.onAccent },
    buttonSecondary: { backgroundColor: 'transparent', borderWidth: 1, borderColor: c.line },
    secondaryLabel: { color: c.ink },
    buttonDisabled: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.line },
    disabledLabel: { color: c.ink3 },
    chip: { backgroundColor: 'transparent', borderWidth: 1, borderColor: c.line },
    chipLabel: { color: c.ink },
    chipOn: { backgroundColor: c.accent, borderColor: c.accent },
    chipOnLabel: { color: c.onAccent },
    checkedIcon: c.ink,
    icon: c.ink2,
    spinner: c.ink2,
  };
}
