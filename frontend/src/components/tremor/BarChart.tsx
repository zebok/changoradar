import React from 'react'
import {
  Bar,
  CartesianGrid,
  Legend,
  BarChart as RechartsBarChart,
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

export interface BarChartProps extends React.HTMLAttributes<HTMLDivElement> {
  data: Record<string, unknown>[]
  index: string
  categories: string[]
  colors?: AvailableChartColorsKeys[]
  valueFormatter?: (value: number) => string
  yAxisWidth?: number
  showLegend?: boolean
  showGridLines?: boolean
  layout?: 'horizontal' | 'vertical'
}

export function BarChart({
  data,
  index,
  categories,
  colors = AvailableChartColors,
  valueFormatter = (v) => v.toLocaleString('es-AR'),
  yAxisWidth = 48,
  showLegend = true,
  showGridLines = true,
  layout = 'horizontal',
  className,
  ...props
}: BarChartProps) {
  const colorMap = React.useMemo(
    () => constructCategoryColors(categories, colors),
    [categories, colors],
  )

  return (
    <div tremor-id="tremor-raw" className={cx('h-72 w-full', className)} {...props}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsBarChart
          data={data}
          layout={layout}
          margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
        >
          {showGridLines ? (
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={layout === 'vertical'}
              horizontal={layout === 'horizontal'}
              className="stroke-slate-200 dark:stroke-slate-800"
            />
          ) : null}
          {layout === 'horizontal' ? (
            <>
              <XAxis
                dataKey={index}
                tick={{ fontSize: 12 }}
                tickLine={false}
                axisLine={false}
                className="fill-slate-500 dark:fill-slate-400"
              />
              <YAxis
                width={yAxisWidth}
                tick={{ fontSize: 12 }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) => valueFormatter(Number(v))}
                className="fill-slate-500 dark:fill-slate-400"
              />
            </>
          ) : (
            <>
              <XAxis
                type="number"
                tick={{ fontSize: 12 }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) => valueFormatter(Number(v))}
              />
              <YAxis
                type="category"
                dataKey={index}
                width={yAxisWidth}
                tick={{ fontSize: 12 }}
                tickLine={false}
                axisLine={false}
              />
            </>
          )}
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
          {showLegend && categories.length > 1 ? <Legend wrapperStyle={{ fontSize: '12px' }} /> : null}
          {categories.map((cat) => (
            <Bar
              key={cat}
              dataKey={cat}
              fill={getColorHex(colorMap.get(cat) ?? 'teal')}
              radius={[6, 6, 0, 0]}
              maxBarSize={42}
            />
          ))}
        </RechartsBarChart>
      </ResponsiveContainer>
    </div>
  )
}
