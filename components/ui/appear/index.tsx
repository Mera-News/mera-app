// Appear: the one way an object fades in (and, when asked, out) across the app.
//
//   {loaded && <Appear>...</Appear>}          arrives with a fade
//   <Appear show={open}>...</Appear>          also fades out before it unmounts
//
// Reanimated's built-in FadeIn / FadeOut (presets.ts), nothing hand-timed. Lite phones keep the fade.
//
// NOT for rows of a virtualized list: a row that mounts while the reader scrolls must not fade in.
// Wrap the list's first content once instead.
import React, { useState } from 'react';
import type { StyleProp, ViewProps, ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { appearIn, appearOut } from './presets';

export interface AppearProps extends Omit<ViewProps, 'style'> {
  /** Given: the children fade out before they unmount. Omitted: enter only. */
  show?: boolean;
  /** False draws the first mount at rest: for content that was already on screen. A later show
   *  after a hide still fades in. */
  animateOnMount?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

export function Appear({ show, animateOnMount = true, style, children, ...rest }: AppearProps): React.ReactElement | null {
  const visible = show ?? true;
  const [hiddenOnce, setHiddenOnce] = useState(false);
  if (!visible && !hiddenOnce) setHiddenOnce(true);
  if (!visible) return null;
  return (
    <Animated.View
      {...rest}
      entering={animateOnMount || hiddenOnce ? appearIn() : undefined}
      exiting={show === undefined ? undefined : appearOut()}
      style={style}
    >
      {children}
    </Animated.View>
  );
}

export { APPEAR } from './tokens';
