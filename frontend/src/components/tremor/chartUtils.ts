export type ColorUtility = 'bg' | 'stroke' | 'fill' | 'text'

export const chartColors = {
  blue: {
    bg: 'bg-blue-500',
    stroke: 'stroke-blue-500',
    fill: 'fill-blue-500',
    text: 'text-blue-500',
    hex: '#3b82f6',
  },
  emerald: {
    bg: 'bg-emerald-500',
    stroke: 'stroke-emerald-500',
    fill: 'fill-emerald-500',
    text: 'text-emerald-500',
    hex: '#10b981',
  },
  violet: {
    bg: 'bg-violet-500',
    stroke: 'stroke-violet-500',
    fill: 'fill-violet-500',
    text: 'text-violet-500',
    hex: '#8b5cf6',
  },
  amber: {
    bg: 'bg-amber-500',
    stroke: 'stroke-amber-500',
    fill: 'fill-amber-500',
    text: 'text-amber-500',
    hex: '#f59e0b',
  },
  gray: {
    bg: 'bg-slate-500',
    stroke: 'stroke-slate-500',
    fill: 'fill-slate-500',
    text: 'text-slate-500',
    hex: '#64748b',
  },
  cyan: {
    bg: 'bg-cyan-500',
    stroke: 'stroke-cyan-500',
    fill: 'fill-cyan-500',
    text: 'text-cyan-500',
    hex: '#06b6d4',
  },
  pink: {
    bg: 'bg-pink-500',
    stroke: 'stroke-pink-500',
    fill: 'fill-pink-500',
    text: 'text-pink-500',
    hex: '#ec4899',
  },
  lime: {
    bg: 'bg-lime-500',
    stroke: 'stroke-lime-500',
    fill: 'fill-lime-500',
    text: 'text-lime-500',
    hex: '#84cc16',
  },
  fuchsia: {
    bg: 'bg-fuchsia-500',
    stroke: 'stroke-fuchsia-500',
    fill: 'fill-fuchsia-500',
    text: 'text-fuchsia-500',
    hex: '#d946ef',
  },
  rose: {
    bg: 'bg-rose-500',
    stroke: 'stroke-rose-500',
    fill: 'fill-rose-500',
    text: 'text-rose-500',
    hex: '#f43f5e',
  },
  teal: {
    bg: 'bg-teal-600',
    stroke: 'stroke-teal-600',
    fill: 'fill-teal-600',
    text: 'text-teal-600',
    hex: '#0d9488',
  },
} as const

export type AvailableChartColorsKeys = keyof typeof chartColors

export const AvailableChartColors: AvailableChartColorsKeys[] = Object.keys(
  chartColors,
) as AvailableChartColorsKeys[]

export function constructCategoryColors(
  categories: string[],
  colors: AvailableChartColorsKeys[],
): Map<string, AvailableChartColorsKeys> {
  const map = new Map<string, AvailableChartColorsKeys>()
  categories.forEach((cat, idx) => {
    map.set(cat, colors[idx % colors.length] ?? 'teal')
  })
  return map
}

export function getColorClassName(color: AvailableChartColorsKeys, type: ColorUtility): string {
  return chartColors[color]?.[type] ?? chartColors.gray[type]
}

export function getColorHex(color: AvailableChartColorsKeys): string {
  return chartColors[color]?.hex ?? chartColors.gray.hex
}
