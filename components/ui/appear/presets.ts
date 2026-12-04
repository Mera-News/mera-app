// The app's one enter and exit: Reanimated's built-in FadeIn and FadeOut (owner: library
// animations, no hand-written motion). Use as `entering={appearIn()}` / `exiting={appearOut()}`.
//
// `ReduceMotion.Never` keeps the short fade on Lite phones: Lite mounts Reanimated's reduced-motion
// switch at the root, which would otherwise land these at once. Built at call time, so a test's
// cut-down Reanimated mock only needs the presets where a component actually renders them.
import { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';
import { APPEAR } from './tokens';

export function appearIn() {
  return FadeIn.duration(APPEAR.in).reduceMotion(ReduceMotion.Never);
}

export function appearOut() {
  return FadeOut.duration(APPEAR.out).reduceMotion(ReduceMotion.Never);
}
