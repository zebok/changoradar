import React from 'react'
import { tv, type VariantProps } from 'tailwind-variants'
import { cx } from './utils'

const badgeVariants = tv({
  base: 'inline-flex items-center gap-x-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
  variants: {
    variant: {
      default:
        'bg-teal-50 text-teal-800 ring-teal-600/25 dark:bg-teal-950/60 dark:text-teal-300 dark:ring-teal-400/30',
      neutral:
        'bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-600/30',
      success:
        'bg-emerald-50 text-emerald-800 ring-emerald-600/25 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-400/30',
      error:
        'bg-red-50 text-red-800 ring-red-600/25 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-400/30',
      warning:
        'bg-amber-50 text-amber-800 ring-amber-600/25 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-400/30',
    },
  },
  defaultVariants: {
    variant: 'default',
  },
})

export interface BadgeProps
  extends React.ComponentPropsWithoutRef<'span'>,
    VariantProps<typeof badgeVariants> {}

export const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className, variant, ...props }, forwardedRef) => {
    return (
      <span
        ref={forwardedRef}
        tremor-id="tremor-raw"
        className={cx(badgeVariants({ variant }), className)}
        {...props}
      />
    )
  },
)
Badge.displayName = 'Badge'
