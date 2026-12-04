// Lite phones default on and mount Reanimated's reduced-motion switch: the fade must opt out of it.
const mockCalls: string[] = [];
jest.mock('react-native-reanimated', () => {
  const chain = (name: string) => {
    const o: Record<string, unknown> = {};
    o.duration = (ms: number) => (mockCalls.push(`${name}.duration(${ms})`), o);
    o.reduceMotion = (r: unknown) => (mockCalls.push(`${name}.reduceMotion(${String(r)})`), o);
    return o;
  };
  return { FadeIn: chain('in'), FadeOut: chain('out'), ReduceMotion: { Never: 'never' } };
});

import { appearIn, appearOut } from '@/components/ui/appear/presets';

it('appearIn and appearOut keep their fade when Reduce Motion is on', () => {
  appearIn();
  appearOut();
  expect(mockCalls).toEqual([
    'in.duration(120)',
    'in.reduceMotion(never)',
    'out.duration(90)',
    'out.reduceMotion(never)',
  ]);
});
