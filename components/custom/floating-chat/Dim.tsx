// Dim: a settled chat card is drawn dimmed. Instant, no fade: the dim is a state, not a transition.
// A wrapper of its own, because the card's root already carries the entering fade on opacity.
import React from 'react';
import { View } from 'react-native';

export function Dim({ on, to, children }: { on: boolean; to: number; children: React.ReactNode }) {
  return <View style={{ opacity: on ? to : 1 }}>{children}</View>;
}
