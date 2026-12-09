import React from 'react'
import { cx } from './utils'

export interface BarListItem {
  key?: string
  name: string
  value: number
  href?: string
  subtitle?: string
  colorClass?: string
}

export interface BarListProps extends React.HTMLAttributes<HTMLDivElement> {
  data: BarListItem[]
  valueFormatter?: (value: number) => string
  sortOrder?: 'ascending' | 'descending' | 'none'
  onValueChange?: (item: BarListItem) => void
}

export function BarList({
  data,
  valueFormatter = (v) => v.toLocaleString('es-AR'),
  sortOrder = 'descending',
  onValueChange,
  className,
  ...props
}: BarListProps) {
  const sorted = React.useMemo(() => {
    if (sortOrder === 'none') return data
    return [...data].sort((a, b) =>
      sortOrder === 'ascending' ? a.value - b.value : b.value - a.value,
    )
  }, [data, sortOrder])

  const maxVal = React.useMemo(
    () => Math.max(...sorted.map((d) => Math.abs(d.value)), 1),
    [sorted],
  )

  return (
    <div
      tremor-id="tremor-raw"
      className={cx('flex flex-col gap-2', className)}
      {...props}
    >
      {sorted.map((item, idx) => {
        const widthPct = Math.max(4, Math.min(100, (Math.abs(item.value) / maxVal) * 100))
        return (
          <div
            key={item.key ?? `${item.name}-${idx}`}
            onClick={() => onValueChange?.(item)}
            className={cx(
              'group flex items-center justify-between gap-3 text-sm',
              onValueChange && 'cursor-pointer',
            )}
          >
            <div className="relative flex min-w-0 flex-1 items-center rounded-lg bg-slate-100/80 dark:bg-slate-800/70">
              <div
                className={cx(
                  'h-9 rounded-lg transition-all duration-300',
                  item.colorClass ?? 'bg-teal-500/20 dark:bg-teal-400/20',
                )}
                style={{ width: `${widthPct}%` }}
              />
              <div className="absolute inset-0 flex items-center justify-between px-3">
                <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                  {item.href ? (
                    <a
                      href={item.href}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:underline"
                    >
                      {item.name}
                    </a>
                  ) : (
                    item.name
                  )}
                </span>
                {item.subtitle ? (
                  <span className="ml-2 shrink-0 text-xs text-slate-500 dark:text-slate-400">
                    {item.subtitle}
                  </span>
                ) : null}
              </div>
            </div>
            <span className="w-24 shrink-0 text-right font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {valueFormatter(item.value)}
            </span>
          </div>
        )
      })}
    </div>
  )
}
