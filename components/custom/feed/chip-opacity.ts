/** How visible a Feed-tab header element is with the pager at `progress`: whole
 *  on the Feed page (`at`), gone one page away. */
export function chipOpacity(progress: number, at: number): number {
  'worklet';
  return Math.max(0, 1 - Math.abs(progress - at));
}
