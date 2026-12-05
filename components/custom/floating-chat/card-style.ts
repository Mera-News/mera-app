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
    // The pill every card button shares; 44pt is the touch floor.
    button: {
      minHeight: 44,
      borderRadius: 999,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    buttonFlex: { flex: 1 },
    // 14pt on a 20pt line: no script is clipped.
    buttonLabel: { fontSize: 14, lineHeight: 20, fontWeight: '600', textAlign: 'center' },
    buttonPrimary: { backgroundColor: c.accent },
    primaryLabel: { color: c.onAccent },
    buttonSecondary: { backgroundColor: 'transparent', borderWidth: 1, borderColor: c.line },
    secondaryLabel: { color: c.ink },
    buttonDestructive: { backgroundColor: 'transparent', borderWidth: 1, borderColor: c.negative },
    destructiveLabel: { color: c.negative },
    // Updating a fact (replace) is not a delete: blue, never the destructive red (owner).
    buttonUpdate: { backgroundColor: 'transparent', borderWidth: 1, borderColor: c.info },
    updateLabel: { color: c.info },
    buttonDisabled: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.line },
    disabledLabel: { color: c.ink3 },
    chip: { backgroundColor: 'transparent', borderWidth: 1, borderColor: c.line },
    // AskChoiceCard's Save all: the one filled chip.
    chipOn: { backgroundColor: c.accent, borderColor: c.accent },
  } as const;
}
