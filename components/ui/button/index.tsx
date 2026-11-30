'use client';
import { maxFontSizeMultiplierFor, type FontScaleTier } from '@/lib/algorithms/policy';
import { useTextScale } from '@/lib/typography/TextScaleContext';
import React from 'react';
import { createButton } from '@gluestack-ui/core/button/creator';
import {
  tva,
  withStyleContext,
  useStyleContext,
} from '@gluestack-ui/utils/nativewind-utils';
import { cssInterop } from 'nativewind';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import type { VariantProps } from 'tailwind-variants';
import { PrimitiveIcon, UIIcon } from '@gluestack-ui/core/icon/creator';

const SCOPE = 'BUTTON';

const Root = withStyleContext(Pressable, SCOPE);

const UIButton = createButton({
  Root: Root,
  Text,
  Group: View,
  Spinner: ActivityIndicator,
  Icon: UIIcon,
});

cssInterop(PrimitiveIcon, {
  className: {
    target: 'style',
    nativeStyleToProp: {
      height: true,
      width: true,
      fill: true,
      color: 'classNameColor',
      stroke: true,
    },
  },
});

/**
 * THE RADIUS LIVES ON THE BASE, AND ONLY ON THE BASE.
 *
 * Buttons are 14pt-radius rectangles (the flat look; were pills). The size
 * variants set padding and height only, and no call site overrides the radius,
 * so this one class is the shape of every button in the app. Change it here or
 * not at all. `variant="link"` sets `px-0` and no fill, so its radius is
 * invisible.
 *
 * The primary fill is the ink button (`accent` on `on-accent`), never the
 * crimson signal colour: crimson is a mark, not a button.
 */
// DISABLED IS NEUTRAL GREY (owner), never a dimmed accent: a solid button
// takes the `surface` fill with a `line` edge, an outline the `line` edge, and every
// label and icon `ink-3`, in both themes. No opacity. The disabled state still
// reaches VoiceOver through the primitive's accessibilityState.
const buttonStyle = tva({
  base: 'group/button rounded-[14px] bg-accent flex-row items-center justify-center data-[focus-visible=true]:web:outline-none data-[focus-visible=true]:web:ring-2 gap-2',
  variants: {
    action: {
      // The ink button: `.btn` on the flat board.
      primary:
        'bg-accent data-[hover=true]:bg-accent data-[active=true]:bg-ink-2 border-accent data-[focus-visible=true]:web:ring-indicator-info',
      secondary:
        'bg-surface-raised border-line data-[hover=true]:bg-surface-raised data-[active=true]:bg-surface data-[focus-visible=true]:web:ring-indicator-info',
      positive:
        'bg-success-500 border-success-300 data-[hover=true]:bg-success-600 data-[hover=true]:border-success-400 data-[active=true]:bg-success-700 data-[active=true]:border-success-500 data-[focus-visible=true]:web:ring-indicator-info',
      // The negative status colour; its label is onAccent (page colour on the
      // light dark-theme red, white on the deep light-theme red: 5.7:1 and 6.4:1).
      negative:
        'bg-negative border-negative data-[hover=true]:bg-negative data-[active=true]:bg-negative data-[focus-visible=true]:web:ring-indicator-info',
      default:
        'bg-transparent data-[hover=true]:bg-surface data-[active=true]:bg-transparent',
    },
    variant: {
      link: 'px-0',
      outline:
        'bg-transparent border border-line data-[hover=true]:bg-surface data-[active=true]:bg-transparent data-[disabled=true]:border-line',
      solid: 'data-[disabled=true]:bg-surface data-[disabled=true]:border-line',
    },

    size: {
      xs: 'px-3.5 h-8',
      sm: 'px-4 h-9',
      md: 'px-5 h-10',
      lg: 'px-6 h-11',
      xl: 'px-7 h-12',
    },
  },
  compoundVariants: [
    {
      action: 'primary',
      variant: 'link',
      class:
        'px-0 bg-transparent data-[hover=true]:bg-transparent data-[active=true]:bg-transparent',
    },
    {
      action: 'secondary',
      variant: 'link',
      class:
        'px-0 bg-transparent data-[hover=true]:bg-transparent data-[active=true]:bg-transparent',
    },
    {
      action: 'positive',
      variant: 'link',
      class:
        'px-0 bg-transparent data-[hover=true]:bg-transparent data-[active=true]:bg-transparent',
    },
    {
      action: 'negative',
      variant: 'link',
      class:
        'px-0 bg-transparent data-[hover=true]:bg-transparent data-[active=true]:bg-transparent',
    },
    {
      action: 'primary',
      variant: 'outline',
      class:
        'bg-transparent data-[hover=true]:bg-surface data-[active=true]:bg-transparent',
    },
    {
      // `.btn.ghost`: a 1px line edge on transparent.
      action: 'secondary',
      variant: 'outline',
      class:
        'bg-transparent border-line data-[hover=true]:bg-surface data-[active=true]:bg-transparent',
    },
    {
      action: 'positive',
      variant: 'outline',
      class:
        'bg-transparent data-[hover=true]:bg-surface data-[active=true]:bg-transparent',
    },
    {
      action: 'negative',
      variant: 'outline',
      class:
        'bg-transparent data-[hover=true]:bg-surface data-[active=true]:bg-transparent',
    },
  ],
});

const buttonTextStyle = tva({
  base: 'text-ink font-semibold font-body web:select-none data-[disabled=true]:text-ink-3',
  parentVariants: {
    action: {
      primary: 'text-ink',
      secondary: 'text-ink-2',
      positive: 'text-positive',
      negative: 'text-negative',
    },
    variant: {
      link: 'data-[hover=true]:underline data-[active=true]:underline',
      outline: '',
      solid:
        'text-typography-0 data-[hover=true]:text-typography-0 data-[active=true]:text-typography-0',
    },
    size: {
      xs: 'text-xs',
      sm: 'text-sm',
      md: 'text-base',
      lg: 'text-lg',
      xl: 'text-xl',
    },
  },
  parentCompoundVariants: [
    {
      variant: 'solid',
      action: 'primary',
      class:
        'text-on-accent font-bold text-[15px] data-[hover=true]:text-on-accent data-[active=true]:text-on-accent',
    },
    {
      variant: 'solid',
      action: 'secondary',
      class: 'text-ink data-[hover=true]:text-ink data-[active=true]:text-ink',
    },
    {
      variant: 'solid',
      action: 'positive',
      class:
        'text-typography-0 data-[hover=true]:text-typography-0 data-[active=true]:text-typography-0',
    },
    {
      variant: 'solid',
      action: 'negative',
      class:
        'text-on-accent font-bold text-[15px] data-[hover=true]:text-on-accent data-[active=true]:text-on-accent',
    },
    {
      variant: 'outline',
      action: 'primary',
      class: 'text-ink font-semibold text-[15px] data-[hover=true]:text-ink data-[active=true]:text-ink',
    },
    {
      variant: 'outline',
      action: 'secondary',
      class:
        'text-ink font-semibold text-[15px] data-[hover=true]:text-ink data-[active=true]:text-ink',
    },
    {
      variant: 'outline',
      action: 'positive',
      class: 'text-ink font-semibold text-[15px] data-[hover=true]:text-ink data-[active=true]:text-ink',
    },
    {
      variant: 'outline',
      action: 'negative',
      class:
        'text-negative font-semibold text-[15px] data-[hover=true]:text-negative data-[active=true]:text-negative',
    },
    {
      // Links are quiet: ink-3 whatever the action.
      variant: 'link',
      action: ['primary', 'secondary', 'positive', 'negative'],
      class: 'text-ink-3 data-[hover=true]:text-ink-3 data-[active=true]:text-ink-3',
    },
  ],
});

const buttonIconStyle = tva({
  base: 'fill-none data-[disabled=true]:text-ink-3',
  parentVariants: {
    variant: {
      link: 'data-[hover=true]:underline data-[active=true]:underline',
      outline: '',
      solid:
        'text-typography-0 data-[hover=true]:text-typography-0 data-[active=true]:text-typography-0',
    },
    size: {
      xs: 'h-3.5 w-3.5',
      sm: 'h-4 w-4',
      md: 'h-[18px] w-[18px]',
      lg: 'h-[18px] w-[18px]',
      xl: 'h-5 w-5',
    },
    action: {
      primary: 'text-ink',
      secondary: 'text-ink-2',
      positive: 'text-positive',
      negative: 'text-negative',
    },
  },
  parentCompoundVariants: [
    {
      variant: 'solid',
      action: 'primary',
      class:
        'text-on-accent data-[hover=true]:text-on-accent data-[active=true]:text-on-accent',
    },
    {
      variant: 'solid',
      action: 'secondary',
      class: 'text-ink data-[hover=true]:text-ink data-[active=true]:text-ink',
    },
    {
      variant: 'solid',
      action: 'positive',
      class:
        'text-typography-0 data-[hover=true]:text-typography-0 data-[active=true]:text-typography-0',
    },
    {
      variant: 'solid',
      action: 'negative',
      class:
        'text-white data-[hover=true]:text-white data-[active=true]:text-white',
    },
    {
      variant: 'link',
      action: ['primary', 'secondary', 'positive', 'negative'],
      class: 'text-ink-3 data-[hover=true]:text-ink-3 data-[active=true]:text-ink-3',
    },
  ],
});

const buttonGroupStyle = tva({
  base: '',
  variants: {
    space: {
      'xs': 'gap-1',
      'sm': 'gap-2',
      'md': 'gap-3',
      'lg': 'gap-4',
      'xl': 'gap-5',
      '2xl': 'gap-6',
      '3xl': 'gap-7',
      '4xl': 'gap-8',
    },
    isAttached: {
      true: 'gap-0',
    },
    flexDirection: {
      'row': 'flex-row',
      'column': 'flex-col',
      'row-reverse': 'flex-row-reverse',
      'column-reverse': 'flex-col-reverse',
    },
  },
});

type IButtonProps = Omit<
  React.ComponentPropsWithoutRef<typeof UIButton>,
  'context'
> &
  VariantProps<typeof buttonStyle> & { className?: string };

const Button = React.forwardRef<
  React.ElementRef<typeof UIButton>,
  IButtonProps
>(
  (
    { className, variant = 'solid', size = 'md', action = 'primary', ...props },
    ref
  ) => {
    return (
      <UIButton
        ref={ref}
        {...props}
        className={buttonStyle({ variant, size, action, class: className })}
        context={{ variant, size, action }}
      />
    );
  }
);

type IButtonTextProps = React.ComponentPropsWithoutRef<typeof UIButton.Text> &
  VariantProps<typeof buttonTextStyle> & {
    className?: string;
    /** See `lib/algorithms/policy.ts`. Defaults to `chrome`. */
    scaleTier?: FontScaleTier;
  };

const ButtonText = React.forwardRef<
  React.ElementRef<typeof UIButton.Text>,
  IButtonTextProps
>(({ className, variant, size, action, scaleTier = 'chrome', ...props }, ref) => {
  const {
    variant: parentVariant,
    size: parentSize,
    action: parentAction,
  } = useStyleContext(SCOPE);
  const userScale = useTextScale();

  return (
    <UIButton.Text
      ref={ref}
      // `chrome`, not `content`: a button's width is set by its row and its
      // height by a size variant, so a label that keeps growing pushes siblings
      // off-screen rather than becoming more readable. Before `{...props}` so a
      // call site can still override.
      maxFontSizeMultiplier={maxFontSizeMultiplierFor(scaleTier, userScale)}
      {...props}
      className={buttonTextStyle({
        parentVariants: {
          variant: parentVariant,
          size: parentSize,
          action: parentAction,
        },
        variant: variant as 'link' | 'outline' | 'solid' | undefined,
        size: size as 'xs' | 'sm' | 'md' | 'lg' | 'xl' | undefined,
        action: action as
          | 'primary'
          | 'secondary'
          | 'positive'
          | 'negative'
          | undefined,
        class: className,
      })}
    />
  );
});

const ButtonSpinner = UIButton.Spinner;

type IButtonIcon = React.ComponentPropsWithoutRef<typeof UIButton.Icon> &
  VariantProps<typeof buttonIconStyle> & {
    className?: string | undefined;
    as?: React.ElementType;
    height?: number;
    width?: number;
  };

const ButtonIcon = React.forwardRef<
  React.ElementRef<typeof UIButton.Icon>,
  IButtonIcon
>(({ className, size, ...props }, ref) => {
  const {
    variant: parentVariant,
    size: parentSize,
    action: parentAction,
  } = useStyleContext(SCOPE);

  if (typeof size === 'number') {
    return (
      <UIButton.Icon
        ref={ref}
        {...props}
        className={buttonIconStyle({ class: className })}
        size={size}
      />
    );
  } else if (
    (props.height !== undefined || props.width !== undefined) &&
    size === undefined
  ) {
    return (
      <UIButton.Icon
        ref={ref}
        {...props}
        className={buttonIconStyle({ class: className })}
      />
    );
  }
  return (
    <UIButton.Icon
      {...props}
      className={buttonIconStyle({
        parentVariants: {
          size: parentSize,
          variant: parentVariant,
          action: parentAction,
        },
        size: size as 'xs' | 'sm' | 'md' | 'lg' | 'xl' | undefined,
        class: className,
      })}
      ref={ref}
    />
  );
});

type IButtonGroupProps = React.ComponentPropsWithoutRef<typeof UIButton.Group> &
  VariantProps<typeof buttonGroupStyle>;

const ButtonGroup = React.forwardRef<
  React.ElementRef<typeof UIButton.Group>,
  IButtonGroupProps
>(
  (
    {
      className,
      space = 'md',
      isAttached = false,
      flexDirection = 'column',
      ...props
    },
    ref
  ) => {
    return (
      <UIButton.Group
        className={buttonGroupStyle({
          class: className,
          space: space as 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl' | undefined,
          isAttached: isAttached as boolean,
          flexDirection: flexDirection as 'row' | 'column' | 'row-reverse' | 'column-reverse' | undefined,
        })}
        {...props}
        ref={ref}
      />
    );
  }
);

Button.displayName = 'Button';
ButtonText.displayName = 'ButtonText';
ButtonSpinner.displayName = 'ButtonSpinner';
ButtonIcon.displayName = 'ButtonIcon';
ButtonGroup.displayName = 'ButtonGroup';

export { Button, ButtonText, ButtonSpinner, ButtonIcon, ButtonGroup };
