import React from 'react'
import { cx } from './utils'

export interface TrackerBlockProps {
  key?: string | number
  color?: string
  tooltip?: string
}

export interface TrackerProps extends React.HTMLAttributes<HTMLDivElement> {
  data: TrackerBlockProps[]
  defaultBackgroundColor?: string
}

export function Tracker({
  data,
  defaultBackgroundColor = 'bg-slate-300 dark:bg-slate-700',
  className,
  ...props
}: TrackerProps) {
  return (
    <div
      tremor-id="tremor-raw"
      className={cx('flex h-8 w-full items-center gap-1', className)}
      {...props}
    >
      {data.map((block, idx) => (
        <div
          key={block.key ?? idx}
          title={block.tooltip}
          className={cx(
            'h-full flex-1 rounded-sm transition-opacity hover:opacity-80',
            block.color ?? defaultBackgroundColor,
          )}
        />
      ))}
    </div>
  )
}
