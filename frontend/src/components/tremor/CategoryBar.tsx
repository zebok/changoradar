import React from 'react'
import { AvailableChartColors, type AvailableChartColorsKeys, getColorClassName } from './chartUtils'
import { cx } from './utils'

export interface CategoryBarProps extends React.HTMLAttributes<HTMLDivElement> {
  values: number[]
  colors?: AvailableChartColorsKeys[]
  marker?: { value: number; tooltip?: string; showAnimation?: boolean }
  showLabels?: boolean
}

export function CategoryBar({
  values,
  colors = AvailableChartColors,
  marker,
  showLabels = true,
  className,
  ...props
}: CategoryBarProps) {
  const total = values.reduce((acc, v) => acc + v, 0) || 1
  const markerPct = marker ? Math.max(0, Math.min(100, (marker.value / total) * 100)) : null

  return (
    <div tremor-id="tremor-raw" className={cx('w-full', className)} {...props}>
      {showLabels ? (
        <div className="mb-1.5 flex justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>Muy barato</span>
          <span>Mediana mercado</span>
          <span>Sobreprecio</span>
        </div>
      ) : null}
      <div className="relative flex h-3 w-full items-center overflow-visible rounded-full bg-slate-100 dark:bg-slate-800">
        <div className="flex h-full w-full overflow-hidden rounded-full">
          {values.map((val, idx) => {
            const color = colors[idx % colors.length] ?? 'gray'
            return (
              <div
                key={idx}
                className={cx('h-full', getColorClassName(color, 'bg'))}
                style={{ width: `${(val / total) * 100}%` }}
              />
            )
          })}
        </div>
        {markerPct != null ? (
          <div
            title={marker?.tooltip}
            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${markerPct}%` }}
          >
            <div className="h-5 w-2 rounded-full border-2 border-white bg-slate-900 shadow dark:border-slate-900 dark:bg-white" />
          </div>
        ) : null}
      </div>
    </div>
  )
}
