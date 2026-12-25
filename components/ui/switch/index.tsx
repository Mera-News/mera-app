'use client';
import React from 'react';
import { Switch as RNSwitch } from 'react-native';
import { createSwitch } from '@gluestack-ui/core/switch/creator';
import { tva, withStyleContext } from '@gluestack-ui/utils/nativewind-utils';
import type { VariantProps } from '@gluestack-ui/utils/nativewind-utils';
import { useColors, useThemeMode } from '@/lib/theme/tokens';

// One look for every switch, in both themes: a white thumb on a track that holds 3:1 against it and the
// page. The thumb must stay white: iOS ignores a thumb colour until the first toggle, so any other one
// gives a switch two looks. (`positive` is too pale under white in the dark theme.)
const THUMB = '#FFFFFF';
const TRACK_ON = '#2E8B57';
const TRACK_OFF = '#707074';
// iOS lays its own 30% grey over the OFF background; this is what comes out as TRACK_OFF in light.
const IOS_OFF_LIGHT = '#868689';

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
>(function Switch({ className, size = 'md', ...props }, ref) {
  const c = useColors();
  const light = useThemeMode() === 'light';
  return (
    <UISwitch
      ref={ref}
      trackColor={{ false: TRACK_OFF, true: TRACK_ON }}
      thumbColor={THUMB}
      ios_backgroundColor={light ? IOS_OFF_LIGHT : c.line}
      {...props}
      className={switchStyle({ size, class: className })}
    />
  );
});

Switch.displayName = 'Switch';
export { Switch };
