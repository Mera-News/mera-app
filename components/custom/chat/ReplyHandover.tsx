// The first-words handover: the streaming reply takes the wait row's slot.
//
// Rendered as `MessageContent`'s container (`as`), so the bubble keeps its own
// styles and the thread keeps one item: the deriver drops the typing item in
// the render that shows the first text, and a second list item would add
// height. The streaming item's facts arrive through `StreamingReplyContext`
// because `as` receives only the container props.
//
// Cloud, first time this reply is seen: the text fades in (appearIn) where the
// phase words were. A replay (scroll-back, reopened chat) and on device: no fade.
// The bubble holds the wait row's height while it streams, so nothing outside
// the slot moves.

import { appearIn } from '@/components/ui/appear/presets';
import React, { createContext, forwardRef, useContext, useEffect, useState } from 'react';
import { View, type ViewInstance, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useWaitRowHeight } from './use-wait-row-height';

export interface StreamingReplyInfo {
  id: string;
  showWords: boolean;
  engine: 'cloud' | 'local';
  /** No live steps box this turn, so the reply takes the wait row's slot. */
  handover: boolean;
}

export const StreamingReplyContext = createContext<StreamingReplyInfo | null>(null);

// ponytail: grows by one short id per handover for the session; a FlatList
// recycle or a reopened chat must never replay one.
const played = new Set<string>();

interface StreamingBubbleProps {
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children?: React.ReactNode;
}

export const StreamingBubble = forwardRef<ViewInstance, StreamingBubbleProps>(function StreamingBubble(
  { style, testID, children },
  ref,
) {
  const live = useContext(StreamingReplyContext);
  // THE SLOT IS HELD FOR THE BUBBLE'S LIFE. The context clears when the stream
  // ends; releasing the wait row's height then shrank a short reply under the
  // reader and moved the thread above it. Only a reply that took the wait
  // row's place (`handover`) holds it: a persona answer lands beside its box.
  // ponytail: a short reply keeps the row's height until the chat remounts.
  const [held, setHeld] = useState<StreamingReplyInfo | null>(null);
  if (live?.handover && held?.id !== live.id) setHeld(live);
  const info = live ?? held;
  const rowHeight = useWaitRowHeight(held?.showWords ?? false, held?.engine ?? 'cloud');
  const [fade] = useState(() => !!info && info.handover && info.engine === 'cloud' && !played.has(info.id));

  useEffect(() => {
    if (fade && info) played.add(info.id);
    // Once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View ref={ref} testID={testID} style={[style, held ? { minHeight: rowHeight } : null]}>
      <Animated.View entering={fade ? appearIn() : undefined}>{children}</Animated.View>
    </View>
  );
});

export default StreamingBubble;
