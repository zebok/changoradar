import {
  RiAddLine,
  RiArrowUpDownLine,
  RiCheckboxBlankCircleLine,
  RiCheckboxCircleFill,
  RiDeleteBin6Line,
  RiHome4Line,
  RiShareForwardLine,
  RiSubtractLine,
  RiWhatsappLine,
} from '@remixicon/react'
import { useQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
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
import { cx } from '@/components/tremor/utils'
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
    toggleCartItemChecked,
    assignCartItem,
    clearCart,
    loadStarterCart,
    loadFavsIntoCart,
    households,
    activeHouseholdId,
    activeHousehold,
    realtimeConnected,
    switchHousehold,
    createInviteLink,
    showToast,
  } = useAppState()

  const [itemInput, setItemInput] = useState('')
  const [qtyInput, setQtyInput] = useState(1)
  const [sorting, setSorting] = useState<SortingState>([])
  const [inviting, setInviting] = useState(false)

  const { data: searchIndex, isLoading } = useQuery(searchIndexQueryOptions(true))

  // Optimizar sobre ítems aún pendientes (si están todos tildados, optimizar el total)
  const activeCartForOptimization = useMemo(() => {
    const unchecked = cart.filter((c) => !c.checked)
    return unchecked.length > 0 ? unchecked : cart
  }, [cart])

  const result = useMemo(
    () => optimizeCartExact(activeCartForOptimization, searchIndex?.items ?? []),
    [activeCartForOptimization, searchIndex],
  )

  const checkedCount = useMemo(() => cart.filter((c) => c.checked).length, [cart])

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
          subtitle: `${v.covered}/${activeCartForOptimization.length} ítems`,
        })),
    [result.storeTotals, activeCartForOptimization.length],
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

  const handleQuickInvite = async () => {
    if (!activeHousehold) return
    setInviting(true)
    const res = await createInviteLink(activeHousehold.id)
    setInviting(false)
    if (!res.ok || !res.whatsappUrl) {
      showToast(res.message ?? 'No se pudo generar la invitación')
      return
    }
    window.open(res.whatsappUrl, '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="space-y-5">
      {/* Selector de contexto: Mi Changuito Personal vs Hogares compartidos */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => void switchHousehold(null)}
            className={cx(
              'shrink-0 rounded-xl border px-3 py-1.5 text-xs font-semibold transition',
              activeHouseholdId === null
                ? 'border-teal-600 bg-teal-700 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200',
            )}
          >
            🛒 Personal
          </button>

          {households.map((hh) => (
            <button
              key={hh.id}
              type="button"
              onClick={() => void switchHousehold(hh.id)}
              className={cx(
                'inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition',
                activeHouseholdId === hh.id
                  ? 'border-teal-600 bg-teal-700 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200',
              )}
            >
              <span>{hh.emoji}</span>
              <span>{hh.name}</span>
              <span className="opacity-75">({hh.members.length})</span>
            </button>
          ))}

          <Link
            to="/hogar"
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-dashed border-slate-300 px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 dark:border-slate-700 dark:text-teal-400 dark:hover:bg-teal-950/30"
          >
            <RiHome4Line className="h-3.5 w-3.5" />
            {households.length === 0 ? 'Compartir en pareja / familia' : 'Gestionar Hogares'}
          </Link>
        </div>

        {activeHousehold ? (
          <div className="flex items-center gap-2">
            {realtimeConnected ? (
              <Badge variant="success">● Sincronizado en vivo</Badge>
            ) : (
              <Badge variant="neutral">Conectando…</Badge>
            )}
            <button
              type="button"
              disabled={inviting}
              onClick={() => void handleQuickInvite()}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <RiWhatsappLine className="h-3.5 w-3.5" />
              Invitar
            </button>
          </div>
        ) : null}
      </div>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">
              {activeHousehold
                ? `${activeHousehold.emoji} Changuito de ${activeHousehold.name}`
                : 'Mi Changuito Optimizado'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {activeHousehold
                ? `Lista compartida en tiempo real (${activeHousehold.members.length} miembros). Tildá productos mientras recorrés el súper.`
                : 'Optimizador exacto sobre las 6 cadenas (evalúa las 63 combinaciones posibles entre 1, 2 o más supermercados).'}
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

        {/* Lista editable con checkbox de tachado en vivo + asignación por miembro */}
        {cart.length > 0 ? (
          <div className="mt-4">
            {checkedCount > 0 ? (
              <p className="mb-2 text-xs text-slate-500">
                {checkedCount} de {cart.length} productos ya tachados en el carrito físico (la optimización calcula sobre los pendientes).
              </p>
            ) : null}
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
              {cart.map((entry, idx) => (
                <div
                  key={`${entry.cloudId ?? entry.id ?? entry.query}-${idx}`}
                  className={cx(
                    'flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm transition',
                    entry.checked && 'bg-slate-50/80 opacity-65 dark:bg-slate-900/50',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => toggleCartItemChecked(idx)}
                    aria-label={entry.checked ? 'Desmarcar producto' : 'Marcar como comprado'}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    {entry.checked ? (
                      <RiCheckboxCircleFill className="h-5 w-5 shrink-0 text-teal-600" />
                    ) : (
                      <RiCheckboxBlankCircleLine className="h-5 w-5 shrink-0 text-slate-300 dark:text-slate-600" />
                    )}
                    <span
                      className={cx(
                        'truncate font-medium text-slate-800 dark:text-slate-100',
                        entry.checked && 'line-through text-slate-400',
                      )}
                    >
                      {entry.query}
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {activeHousehold && activeHousehold.members.length > 1 ? (
                      <select
                        value={entry.assignedTo ?? ''}
                        onChange={(e) => assignCartItem(idx, e.target.value || null)}
                        aria-label="Asignar a miembro"
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      >
                        <option value="">Sin asignar</option>
                        {activeHousehold.members.map((m) => (
                          <option key={m.user_id} value={m.user_id}>
                            {m.nickname || 'Miembro'}
                          </option>
                        ))}
                      </select>
                    ) : null}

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
