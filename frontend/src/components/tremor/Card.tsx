import React from 'react'
import { cx } from './utils'

export interface CardProps extends React.ComponentPropsWithoutRef<'div'> {}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, ...props }, forwardedRef) => {
    return (
      <div
        ref={forwardedRef}
        tremor-id="tremor-raw"
        className={cx(
          'relative w-full rounded-2xl border p-5 text-left shadow-xs',
          'bg-white dark:bg-slate-900',
          'border-slate-200/90 dark:border-slate-800',
          className,
        )}
        {...props}
      />
    )
  },
)
Card.displayName = 'Card'
