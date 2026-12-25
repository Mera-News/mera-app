'use client';
import React, { useEffect, useState } from 'react';
import { Platform, Switch as RNSwitch } from 'react-native';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { createSwitch } from '@gluestack-ui/core/switch/creator';
import { tva, withStyleContext } from '@gluestack-ui/utils/nativewind-utils';
import type { VariantProps } from '@gluestack-ui/utils/nativewind-utils';
import { useColors, useThemeMode } from '@/lib/theme/tokens';

// iOS lays its own 30% grey over the OFF background; under it these come out nearest to `line`, the OFF track.
const IOS_OFF = { dark: '#000000', light: '#FFFFFF' };

/** iOS drops a thumb colour set before the switch is first drawn (a new UISwitch, not a recycled one), so
 *  there it is sent once more after that. Two frames of the main thread, not JS's: a second commit made
 *  while the first still waits to mount would merge with it. Unseen until then, so no white thumb shows. */
function useThumbTakesColour(): boolean {
  const [drawn, setDrawn] = useState(Platform.OS !== 'ios');
  useEffect(() => {
    if (drawn) return;
    scheduleOnUI(() => {
      'worklet';
      requestAnimationFrame(() => requestAnimationFrame(() => scheduleOnRN(setDrawn, true)));
    });
  }, [drawn]);
  return drawn;
}

const UISwitch = createSwitch({
  Root: withStyleContext(RNSwitch),
});

const switchStyle = tva({
  base: 'data-[focus=true]:outline-0 data-[focus=true]:ring-2 data-[focus=true]:ring-indicator-primary web:cursor-pointer disabled:cursor-not-allowed data-[disabled=true]:opacity-40 data-[invalid=true]:border-error-700 data-[invalid=true]:rounded-xl data-[invalid=true]:border-2',

  variants: {
    size: {
      sm: 'scale-75',
      md: '',
      lg: 'scale-125',
    },
  },
});

type ISwitchProps = React.ComponentProps<typeof UISwitch> &
  VariantProps<typeof switchStyle>;
const Switch = React.forwardRef<
  React.ComponentRef<typeof UISwitch>,
  ISwitchProps
>(function Switch({ className, size = 'md', style, ...props }, ref) {
  const c = useColors();
  const mode = useThemeMode();
  const drawn = useThumbTakesColour();
  return (
    <UISwitch
      ref={ref}
      // Flat tokens: line track off, ink track on, the page colour as the thumb on it. A caller's own colours win.
      trackColor={{ false: c.line, true: c.accent }}
      thumbColor={!drawn ? undefined : props.value ? c.onAccent : c.ink3}
      ios_backgroundColor={IOS_OFF[mode]}
      {...props}
      style={drawn ? style : [style, { opacity: 0 }]}
      className={switchStyle({ size, class: className })}
    />
  );
});

Switch.displayName = 'Switch';
export { Switch };
