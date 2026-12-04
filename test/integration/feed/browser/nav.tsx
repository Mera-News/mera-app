// A fake navigation object for BrowserScreen: the test emits the modal's transitionEnd itself.
import { render } from '@testing-library/react-native';
import { NavigationContext } from 'expo-router/react-navigation';
import React from 'react';

type Listener = (e: { data: { closing: boolean } }) => void;
const listeners = new Set<Listener>();
const navigation = {
  addListener: (_event: string, cb: Listener) => {
    listeners.add(cb);
    return () => void listeners.delete(cb);
  },
  isFocused: () => true,
  getParent: () => undefined,
};

/** The open fade is over: the deck may attach. */
export const finishOpening = () => listeners.forEach((cb) => cb({ data: { closing: false } }));

/** Renders inside the fake navigation and, unless told otherwise, finishes the open transition. */
export const renderInModal = async (el: React.ReactElement, opts: { opened?: boolean } = {}) => {
  const out = await render(<NavigationContext.Provider value={navigation as never}>{el}</NavigationContext.Provider>);
  if (opts.opened !== false) await React.act(async () => finishOpening());
  return out;
};
