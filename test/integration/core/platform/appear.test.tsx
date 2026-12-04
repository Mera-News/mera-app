// <Appear>: Reanimated's built-in FadeIn on mount, FadeOut before unmount when `show` is given.
// The reanimated mock runs no animation, so what is asserted is mounting and which presets are wired.
import { render } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';
import { Appear, APPEAR } from '@/components/ui/appear';

const box = (view: { getByTestId: (id: string) => { props: Record<string, unknown> } }) => view.getByTestId('box').props;

it('has the snappy fade timings', () => {
  expect(APPEAR).toEqual({ in: 120, out: 90 });
});

it('mounts with an entering fade and no exit when `show` is omitted', async () => {
  const view = await render(<Appear testID="box"><Text>hello</Text></Appear>);
  expect(view.getByText('hello')).toBeTruthy();
  expect(box(view).entering).toBeTruthy();
  expect(box(view).exiting).toBeUndefined();
});

it('with `show`, it has an entering and an exiting preset, and unmounts when hidden', async () => {
  const view = await render(<Appear show testID="box"><Text>hello</Text></Appear>);
  expect(box(view).entering).toBeTruthy();
  expect(box(view).exiting).toBeTruthy();

  await view.rerender(<Appear show={false} testID="box"><Text>hello</Text></Appear>);
  expect(view.queryByText('hello')).toBeNull();
});

it('`show` false at mount renders nothing, and a later show fades in', async () => {
  const view = await render(<Appear show={false} animateOnMount={false} testID="box"><Text>hello</Text></Appear>);
  expect(view.queryByText('hello')).toBeNull();

  await view.rerender(<Appear show animateOnMount={false} testID="box"><Text>hello</Text></Appear>);
  expect(view.getByText('hello')).toBeTruthy();
  expect(box(view).entering).toBeTruthy();
});

it('`animateOnMount` false skips the first enter', async () => {
  const view = await render(<Appear show animateOnMount={false} testID="box"><Text>hello</Text></Appear>);
  expect(box(view).entering).toBeUndefined();
  expect(box(view).exiting).toBeTruthy();
});
