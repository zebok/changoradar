import {
  RiAddLine,
  RiArrowUpDownLine,
  RiDeleteBin6Line,
  RiShareForwardLine,
  RiSubtractLine,
} from '@remixicon/react'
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
import { Badge } from '@/components/tremor/Badge'
import { BarList } from '@/components/tremor/BarList'
import { Card } from '@/components/tremor/Card'
import { searchIndexQueryOptions } from '@/lib/dataApi'
import { fmtARS, storeInfo } from '@/lib/format'
import {
  type OptimizedCartLine,
  buildWhatsAppSummary,
  optimizeCartExact,
} from '@/lib/optimizer'
import { useAppState } from '@/lib/storage'

export const Route = createFileRoute('/changuito')({
  component: CartPage,
})

function CartPage() {
  const {
    cart,
    addOrUpdateCart,
    removeCartItem,
    clearCart,
    loadStarterCart,
    loadFavsIntoCart,
    showToast,
  } = useAppState()

  const [itemInput, setItemInput] = useState('')
  const [qtyInput, setQtyInput] = useState(1)
  const [sorting, setSorting] = useState<SortingState>([])

  const { data: searchIndex, isLoading } = useQuery(searchIndexQueryOptions(true))

  const result = useMemo(
    () => optimizeCartExact(cart, searchIndex?.items ?? []),
    [cart, searchIndex],
  )

  const columns = useMemo<ColumnDef<OptimizedCartLine>[]>(
    () => [
      {
        accessorFn: (row) => row.matchedName ?? row.entry.query,
        id: 'product',
        header: 'Producto',
        cell: ({ row }) => (
          <div>
            <p className="font-medium text-slate-900 dark:text-slate-100">
              {row.original.matchedName ?? row.original.entry.query}
            </p>
            {row.original.matchedName &&
            row.original.matchedName.toLowerCase() !== row.original.entry.query.toLowerCase() ? (
              <p className="text-[11px] text-slate-400">Pedido: {row.original.entry.query}</p>
            ) : null}
          </div>
        ),
      },
      {
        accessorFn: (row) => row.entry.qty,
        id: 'qty',
        header: 'Cant.',
        cell: ({ row }) => <span className="tabular-nums">{row.original.entry.qty}</span>,
      },
      {
        accessorFn: (row) => row.bestStore ?? 'zzz',
        id: 'bestStore',
        header: 'Mejor Súper',
        cell: ({ row }) =>
          row.original.bestStore ? (
            <Badge variant="default">{storeInfo(row.original.bestStore).name}</Badge>
          ) : (
            <Badge variant="neutral">Sin match</Badge>
          ),
      },
      {
        accessorFn: (row) => row.subtotal ?? 0,
        id: 'subtotal',
        header: 'Subtotal',
        cell: ({ row }) => (
          <span className="font-bold tabular-nums text-slate-900 dark:text-white">
            {fmtARS(row.original.subtotal)}
          </span>
        ),
      },
    ],
    [],
  )

  const table = useReactTable({
    data: result.lines,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  const storeBarData = useMemo(
    () =>
      Object.entries(result.storeTotals)
        .filter(([, v]) => v.covered > 0)
        .map(([storeKey, v]) => ({
          key: storeKey,
          name: storeInfo(storeKey).name,
          value: v.total,
          subtitle: `${v.covered}/${cart.length} ítems`,
        })),
    [result.storeTotals, cart.length],
  )

  const handleCopyWA = async () => {
    const text = buildWhatsAppSummary(result)
    try {
      await navigator.clipboard.writeText(text)
      showToast('Resumen copiado — listo para pegar en WhatsApp')
    } catch {
      showToast('No se pudo copiar al portapapeles')
    }
  }

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">
              Mi Changuito Optimizado
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Optimizador exacto sobre las 6 cadenas (evalúa las 63 combinaciones posibles entre 1, 2 o más supermercados).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={loadStarterCart}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Canasta ejemplo
            </button>
            <button
              type="button"
              onClick={loadFavsIntoCart}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Traer favoritos
            </button>
            {cart.length > 0 ? (
              <button
                type="button"
                onClick={clearCart}
                className="rounded-xl px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
              >
                Vaciar
              </button>
            ) : null}
          </div>
        </div>

        <form
          className="mt-4 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!itemInput.trim()) return
            addOrUpdateCart(itemInput.trim(), qtyInput)
            setItemInput('')
            setQtyInput(1)
          }}
        >
          <input
            value={itemInput}
            onChange={(e) => setItemInput(e.target.value)}
            placeholder="Ej: yerba playadito 1kg, leche entera, pañales pampers…"
            className="min-w-[220px] flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            required
          />
          <input
            type="number"
            min={1}
            max={50}
            value={qtyInput}
            onChange={(e) => setQtyInput(Math.max(1, Number(e.target.value) || 1))}
            className="w-20 rounded-xl border border-slate-200 px-3 py-2.5 text-center text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800"
            aria-label="Cantidad"
          />
          <button
            type="submit"
            className="rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
          >
            + Agregar
          </button>
        </form>

        {/* Lista editable de ítems */}
        {cart.length > 0 ? (
          <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
            {cart.map((entry, idx) => (
              <div
                key={`${entry.id ?? entry.query}-${idx}`}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
              >
                <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                  {entry.query}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => addOrUpdateCart(entry.query, -1, entry.id, entry.cat)}
                    className="rounded-lg border border-slate-200 p-1 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <RiSubtractLine className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-7 text-center font-bold tabular-nums">{entry.qty}</span>
                  <button
                    type="button"
                    onClick={() => addOrUpdateCart(entry.query, 1, entry.id, entry.cat)}
                    className="rounded-lg border border-slate-200 p-1 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <RiAddLine className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeCartItem(idx)}
                    aria-label="Quitar ítem"
                    className="ml-1 rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                  >
                    <RiDeleteBin6Line className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-6 text-center text-sm text-slate-500">
            Tu changuito está vacío. Cargá la <strong>Canasta ejemplo</strong> o sumá productos desde la Tienda.
          </p>
        )}
      </Card>

      {cart.length > 0 && !isLoading ? (
        <>
          {/* KPIs: 1 súper vs 2 súpers vs compra partida */}
          <div className="grid gap-4 md:grid-cols-3">
            <Card className="border-l-4 border-l-teal-600">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Mejor compra en 1 solo súper
              </p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                {result.bestSingle ? fmtARS(result.bestSingle.totalCost) : '—'}
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                {result.bestSingle
                  ? `${storeInfo(result.bestSingle.stores[0] ?? '').name} · ${result.bestSingle.itemsCovered}/${result.bestSingle.totalItems} ítems (${result.bestSingle.coveragePct}%)`
                  : 'Sin coincidencias'}
              </p>
            </Card>

            <Card className="border-l-4 border-l-blue-600">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Óptimo en 2 súpers (ideal pareja)
              </p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                {result.bestTwoStores ? fmtARS(result.bestTwoStores.totalCost) : '—'}
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                {result.bestTwoStores
                  ? `${result.bestTwoStores.stores.map((s) => storeInfo(s).name).join(' + ')}${
                      result.savingsTwoVsSingle > 0
                        ? ` · Ahorrás ${fmtARS(result.savingsTwoVsSingle)}`
                        : ''
                    }`
                  : '—'}
              </p>
            </Card>

            <Card className="border-l-4 border-l-amber-500">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Compra partida óptima (máx. ahorro)
              </p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                {result.bestSplit ? fmtARS(result.bestSplit.totalCost) : '—'}
              </p>
              <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
                {result.savingsSplitVsSingle > 0
                  ? `Ahorrás ${fmtARS(result.savingsSplitVsSingle)} vs. comprar en 1 solo súper`
                  : 'Ya estás en el mínimo posible'}
              </p>
            </Card>
          </div>

          {/* Tremor BarList por supermercado */}
          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Total estimado por supermercado
              </h2>
              <button
                type="button"
                onClick={handleCopyWA}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <RiShareForwardLine className="h-4 w-4" />
                Copiar para WhatsApp
              </button>
            </div>
            <BarList
              data={storeBarData}
              sortOrder="ascending"
              valueFormatter={(v) => fmtARS(v)}
            />
          </Card>

          {/* TanStack Table ítem por ítem */}
          <Card>
            <h2 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
              Detalle ítem por ítem (Compra Partida Óptima)
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
                  {table.getHeaderGroups().map((hg) => (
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
                  {table.getRowModel().rows.map((row) => (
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
        </>
      ) : null}
    </div>
  )
}
