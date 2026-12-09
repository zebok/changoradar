import { RiArrowUpDownLine, RiExternalLinkLine } from '@remixicon/react'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import {
  type ColumnDef,
  type SortingState,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { useMemo, useState } from 'react'
import { AreaChart } from '@/components/tremor/AreaChart'
import { Badge } from '@/components/tremor/Badge'
import { BarChart } from '@/components/tremor/BarChart'
import { BarList } from '@/components/tremor/BarList'
import { Card } from '@/components/tremor/Card'
import { Tracker } from '@/components/tremor/Tracker'
import { analyticsQueryOptions, catalogIndexQueryOptions, qualityQueryOptions } from '@/lib/dataApi'
import { fmtARS, storeInfo } from '@/lib/format'
import type { CazabobosRow } from '@/types/catalog'

export const Route = createFileRoute('/analytics')({
  component: AnalyticsPage,
})

function AnalyticsPage() {
  const { data: analytics, isLoading } = useQuery(analyticsQueryOptions())
  const { data: quality } = useQuery(qualityQueryOptions())
  const { data: catalogIndex } = useQuery(catalogIndexQueryOptions())
  const [sorting, setSorting] = useState<SortingState>([
    { id: 'overprice_vs_rival_pct', desc: true },
  ])

  const compRows = useMemo(
    () =>
      (analytics?.competitiveness ?? [])
        .filter((r) => r.store !== 'split_optimal' && r.comparable_eans > 0)
        .map((r) => ({
          ...r,
          Cadena: storeInfo(r.store).name,
          'Win-Rate (%)': r.win_rate_pct,
          'Índice Mediana': r.price_index_vs_median,
        })),
    [analytics],
  )

  const inflationSeries = useMemo(() => {
    const byDate = new Map<string, Record<string, unknown>>()
    for (const row of analytics?.basket_history ?? []) {
      const label = row.store === 'split_optimal' ? 'Compra Partida' : storeInfo(row.store).name
      const entry = byDate.get(row.dt) ?? { dt: row.dt }
      entry[label] = Math.round(row.basket_cost_ars)
      byDate.set(row.dt, entry)
    }
    return Array.from(byDate.values()).sort((a, b) =>
      String(a.dt).localeCompare(String(b.dt)),
    )
  }, [analytics])

  const inflationCategories = useMemo(() => {
    const keys = new Set<string>()
    for (const row of inflationSeries) {
      for (const k of Object.keys(row)) {
        if (k !== 'dt') keys.add(k)
      }
    }
    return Array.from(keys)
  }, [inflationSeries])

  const cazabobosColumns = useMemo<ColumnDef<CazabobosRow>[]>(
    () => [
      {
        accessorKey: 'product_name',
        header: 'Producto',
        cell: ({ row }) => (
          <span className="line-clamp-2 font-medium text-slate-900 dark:text-slate-100">
            {row.original.product_name}
          </span>
        ),
      },
      {
        accessorKey: 'promo_store',
        header: 'Promo en',
        cell: ({ row }) => (
          <Badge variant="error">
            {storeInfo(row.original.promo_store).name} (-{Math.round(row.original.advertised_discount_pct)}%)
          </Badge>
        ),
      },
      {
        accessorKey: 'promo_price',
        header: 'Precio Promo',
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums">{fmtARS(row.original.promo_price)}</span>
        ),
      },
      {
        accessorKey: 'rival_store',
        header: 'Más barato en',
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-1">
            <Badge variant="success">{storeInfo(row.original.rival_store).name}</Badge>
            {row.original.rival_url ? (
              <a
                href={row.original.rival_url}
                target="_blank"
                rel="noreferrer"
                className="text-slate-400 hover:text-teal-600"
              >
                <RiExternalLinkLine className="h-3.5 w-3.5" />
              </a>
            ) : null}
          </span>
        ),
      },
      {
        accessorKey: 'rival_price',
        header: 'Precio Rival',
        cell: ({ row }) => (
          <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {fmtARS(row.original.rival_price)}
          </span>
        ),
      },
      {
        accessorKey: 'overprice_vs_rival_pct',
        header: 'Sobreprecio',
        cell: ({ row }) => (
          <Badge variant="error">+{row.original.overprice_vs_rival_pct}%</Badge>
        ),
      },
    ],
    [],
  )

  const cazabobosTable = useReactTable({
    data: analytics?.cazabobos_examples ?? [],
    columns: cazabobosColumns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  const trackerBlocks = useMemo(() => {
    const stores = quality?.stores ?? []
    if (stores.length > 0) {
      return stores.map((st) => ({
        key: st.store_key,
        color:
          st.freshness_status === 'fresh'
            ? 'bg-emerald-500'
            : st.freshness_status === 'carried_forward'
              ? 'bg-amber-400'
              : 'bg-rose-500',
        tooltip: `${st.store_name}: ${st.active_products.toLocaleString('es-AR')} productos (${st.last_dt ?? 'sin fecha'})`,
      }))
    }
    return Object.values(catalogIndex?.meta.stores_freshness ?? {}).map((f) => ({
      key: f.store,
      color: f.age_days === 0 ? 'bg-emerald-500' : 'bg-amber-400',
      tooltip: `${storeInfo(f.store).name}: ${f.products_count.toLocaleString('es-AR')} productos (${f.last_dt})`,
    }))
  }, [quality, catalogIndex])

  if (isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i} className="h-28 animate-pulse bg-slate-100 dark:bg-slate-900" />
        ))}
      </div>
    )
  }

  const topWinner = [...compRows].sort((a, b) => b.win_rate_pct - a.win_rate_pct)[0]

  return (
    <div className="space-y-5">
      {/* KPIs principales (Tremor Cards) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Catálogo Activo
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums">
            {(catalogIndex?.meta.total_items ?? 0).toLocaleString('es-AR')}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {catalogIndex?.categories.length ?? 0} macro-categorías · snapshot {catalogIndex?.meta.latest_dt}
          </p>
        </Card>

        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            EANs Comparables (2+ súpers)
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-teal-700 dark:text-teal-400">
            {(catalogIndex?.meta.cross_store_items ?? 0).toLocaleString('es-AR')}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Cobertura EAN: {quality?.quality_kpis.ean_coverage_pct ?? 100}%
          </p>
        </Card>

        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Líder de Competitividad
          </p>
          <p className="mt-1 text-2xl font-extrabold">
            {topWinner ? topWinner.Cadena : '—'}
          </p>
          <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
            {topWinner
              ? `Gana ${topWinner.win_rate_pct}% de las veces · Índice ${topWinner.price_index_vs_median}`
              : 'Sin datos'}
          </p>
        </Card>

        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Variación del Período
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums">
            {analytics?.weekly_trends
              ? `${analytics.weekly_trends.basket_weekly_inflation_pct > 0 ? '+' : ''}${analytics.weekly_trends.basket_weekly_inflation_pct}%`
              : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {analytics?.weekly_trends.start_date
              ? `${analytics.weekly_trends.start_date} → ${analytics.weekly_trends.end_date}`
              : 'Acumulando serie histórica'}
          </p>
        </Card>
      </div>

      {/* Gráficos principales: Tremor BarChart + AreaChart */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Competitividad por Supermercado (Win-Rate %)
          </h2>
          <p className="mb-4 text-xs text-slate-500">
            Porcentaje de EANs compartidos donde cada cadena ofrece el precio más bajo (DuckDB SQL).
          </p>
          <BarChart
            data={compRows}
            index="Cadena"
            categories={['Win-Rate (%)']}
            colors={['teal']}
            valueFormatter={(v) => `${v}%`}
            showLegend={false}
          />
        </Card>

        <Card>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Evolución Diaria de Canasta (IPC Propio)
          </h2>
          <p className="mb-4 text-xs text-slate-500">
            Costo diario de la canasta de referencia por cadena frente a la Compra Partida óptima.
          </p>
          {inflationSeries.length >= 2 ? (
            <AreaChart
              data={inflationSeries}
              index="dt"
              categories={inflationCategories}
              colors={['teal', 'blue', 'rose', 'amber', 'emerald', 'violet', 'cyan']}
              valueFormatter={(v) => fmtARS(v)}
            />
          ) : (
            <p className="py-16 text-center text-sm text-slate-400">
              Se necesitan al menos 2 snapshots diarios en Gold para graficar la curva.
            </p>
          )}
        </Card>
      </div>

      {/* Mayores subas y bajas (Tremor BarList) */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
            Mayores Subas del Período
          </h2>
          <BarList
            data={(analytics?.weekly_trends.top_increases ?? []).slice(0, 8).map((m) => ({
              key: `${m.store}-${m.product_id}`,
              name: m.name,
              value: m.change_pct,
              subtitle: `${storeInfo(m.store).name} · ${fmtARS(m.end_price)}`,
              colorClass: 'bg-rose-500/20 dark:bg-rose-400/20',
            }))}
            valueFormatter={(v) => `+${v.toFixed(1)}%`}
          />
        </Card>

        <Card>
          <h2 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
            Mayores Bajas / Oportunidades
          </h2>
          <BarList
            data={(analytics?.weekly_trends.top_drops ?? []).slice(0, 8).map((m) => ({
              key: `${m.store}-${m.product_id}`,
              name: m.name,
              value: Math.abs(m.change_pct),
              subtitle: `${storeInfo(m.store).name} · ${fmtARS(m.end_price)}`,
              colorClass: 'bg-emerald-500/20 dark:bg-emerald-400/20',
            }))}
            valueFormatter={(v) => `-${v.toFixed(1)}%`}
          />
        </Card>
      </div>

      {/* Auditoría Cazabobos (TanStack Table ordenable) */}
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Auditoría Automática de Promos “Caza-bobos” (DuckDB SQL)
            </h2>
            <p className="text-xs text-slate-500">
              Ofertas anunciadas (≥10% off) cuyo precio promocional sigue siendo más caro que el rival para el mismo EAN.
            </p>
          </div>
          <Badge variant="error">
            {(analytics?.cazabobos_examples ?? []).length} casos detectados
          </Badge>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
              {cazabobosTable.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {hg.headers.map((header) => (
                    <th
                      key={header.id}
                      onClick={header.column.getToggleSortingHandler()}
                      className="cursor-pointer py-2.5 pr-4 font-semibold select-none"
                    >
                      <span className="inline-flex items-center gap-1">
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        <RiArrowUpDownLine className="h-3.5 w-3.5 opacity-50" />
                      </span>
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {cazabobosTable.getRowModel().rows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="py-2.5 pr-4">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Observabilidad ETL & Data Quality (Tremor Tracker) */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Salud del Pipeline Medallion &amp; Frescura por Cadena
            </h2>
            <p className="text-xs text-slate-500">
              Quality Gate fail-closed + Lakehouse Parquet abierto en Hugging Face Datasets.
            </p>
          </div>
          <Badge variant="success">
            {quality?.quality_kpis.stores_total ?? trackerBlocks.length} cadenas activas
          </Badge>
        </div>

        <Tracker data={trackerBlocks} className="mt-4" />

        <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Fresca hoy
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Carry-forward (último snapshot válido)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Caída / bloqueada
          </span>
        </div>
      </Card>
    </div>
  )
}
