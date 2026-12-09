import React from 'react'
import {
  Area,
  CartesianGrid,
  Legend,
  AreaChart as RechartsAreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  AvailableChartColors,
  type AvailableChartColorsKeys,
  constructCategoryColors,
  getColorHex,
} from './chartUtils'
import { cx } from './utils'

export interface AreaChartProps extends React.HTMLAttributes<HTMLDivElement> {
  data: Record<string, unknown>[]
  index: string
  categories: string[]
  colors?: AvailableChartColorsKeys[]
  valueFormatter?: (value: number) => string
  yAxisWidth?: number
  showLegend?: boolean
  showGridLines?: boolean
  connectNulls?: boolean
}

export function AreaChart({
  data,
  index,
  categories,
  colors = AvailableChartColors,
  valueFormatter = (v) => v.toLocaleString('es-AR'),
  yAxisWidth = 64,
  showLegend = true,
  showGridLines = true,
  connectNulls = true,
  className,
  ...props
}: AreaChartProps) {
  const colorMap = React.useMemo(
    () => constructCategoryColors(categories, colors),
    [categories, colors],
  )

  return (
    <div tremor-id="tremor-raw" className={cx('h-72 w-full', className)} {...props}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsAreaChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
          <defs>
            {categories.map((cat) => {
              const hex = getColorHex(colorMap.get(cat) ?? 'teal')
              const safeId = `grad-${cat.replace(/[^a-zA-Z0-9]/g, '_')}`
              return (
                <linearGradient key={safeId} id={safeId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={hex} stopOpacity={0.22} />
                  <stop offset="95%" stopColor={hex} stopOpacity={0.01} />
                </linearGradient>
              )
            })}
          </defs>
          {showGridLines ? (
            <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-slate-200 dark:stroke-slate-800" />
          ) : null}
          <XAxis
            dataKey={index}
            tick={{ fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            minTickGap={24}
          />
          <YAxis
            width={yAxisWidth}
            tick={{ fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v) => valueFormatter(Number(v))}
          />
          <Tooltip
            formatter={(val) => valueFormatter(Number(val))}
            contentStyle={{
              borderRadius: '12px',
              borderColor: 'rgba(148,163,184,0.3)',
              backgroundColor: 'rgba(15,23,42,0.95)',
              color: '#f8fafc',
              fontSize: '12px',
            }}
          />
          {showLegend ? <Legend wrapperStyle={{ fontSize: '12px' }} /> : null}
          {categories.map((cat) => {
            const hex = getColorHex(colorMap.get(cat) ?? 'teal')
            const safeId = `grad-${cat.replace(/[^a-zA-Z0-9]/g, '_')}`
            return (
              <Area
                key={cat}
                type="monotone"
                dataKey={cat}
                stroke={hex}
                strokeWidth={2}
                fill={`url(#${safeId})`}
                connectNulls={connectNulls}
                dot={false}
              />
            )
          })}
        </RechartsAreaChart>
      </ResponsiveContainer>
    </div>
  )
}
