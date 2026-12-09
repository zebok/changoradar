import {
  RiArrowDownSLine,
  RiArrowUpSLine,
  RiHeartFill,
  RiLayoutGridLine,
  RiSparkling2Line,
} from '@remixicon/react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { zodValidator } from '@tanstack/zod-adapter'
import { useEffect, useMemo, useRef, useState } from 'react'
import { z } from 'zod'
import { ProductCard } from '@/components/ProductCard'
import { Badge } from '@/components/tremor/Badge'
import { Card } from '@/components/tremor/Card'
import { cx } from '@/components/tremor/utils'
import {
  analyticsQueryOptions,
  catalogIndexQueryOptions,
  categoryPartitionQueryOptions,
  searchIndexQueryOptions,
  supabaseSearchQueryOptions,
} from '@/lib/dataApi'
import { CATEGORY_EMOJIS, norm } from '@/lib/format'
import { useAppState } from '@/lib/storage'
import { isSupabaseConfigured } from '@/lib/supabase'
import type { CatalogItem, SearchIndexItem } from '@/types/catalog'

const storeSearchSchema = z.object({
  cat: z.string().optional(),
  q: z.string().optional(),
  store: z.string().optional(),
  comparable: z.boolean().optional(),
  deals: z.boolean().optional(),
  favs: z.boolean().optional(),
  sort: z.enum(['relevance', 'price_asc', 'unit_asc', 'spread_desc', 'discount_desc']).optional(),
})

export const Route = createFileRoute('/')({
  validateSearch: zodValidator(storeSearchSchema),
  component: StorefrontPage,
})

function useResponsiveColumns(): number {
  const [cols, setCols] = useState(() => {
    if (typeof window === 'undefined') return 3
    if (window.innerWidth >= 1280) return 4
    if (window.innerWidth >= 900) return 3
    if (window.innerWidth >= 600) return 2
    return 1
  })

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 1280) setCols(4)
      else if (window.innerWidth >= 900) setCols(3)
      else if (window.innerWidth >= 600) setCols(2)
      else setCols(1)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  return cols
}

const QUICK_CATEGORY_SLUGS = new Set([
  'almacen',
  'lacteos',
  'bebidas',
  'carnes',
  'verduleria',
  'limpieza',
])

const DAILY_SUPERMARKET_SLUGS = new Set([
  'almacen',
  'lacteos',
  'desayuno',
  'bebidas',
  'carnes',
  'verduleria',
  'congelados',
  'limpieza',
  'perfumeria',
])

function StorefrontPage() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const { favorites, activeExclusionKeywords } = useAppState()
  const [allCatsOpen, setAllCatsOpen] = useState(false)

  const activeCat = search.cat ?? 'featured'
  const queryText = search.q ?? ''
  const selectedStore = search.store ?? 'all'
  const onlyComparable = search.comparable ?? false
  const onlyDeals = search.deals ?? false
  const onlyFavs = search.favs ?? false
  const sortBy = search.sort ?? 'relevance'

  const { data: indexData, isLoading: indexLoading, error: indexError } = useQuery(
    catalogIndexQueryOptions(),
  )
  const { data: analytics } = useQuery(analyticsQueryOptions())

  // Solo cargamos la partición de la categoría elegida (descarga liviana por rubro)
  const { data: catPartition, isFetching: catLoading } = useQuery(
    categoryPartitionQueryOptions(activeCat),
  )

  // Búsqueda online primaria vía Supabase RPC `buscar_productos` (devuelve fotos + links + FTS español)
  const hasQuery = queryText.trim().length >= 2
  const { data: supabaseResults, isFetching: supabaseSearching } = useQuery(
    supabaseSearchQueryOptions({
      query: queryText,
      category: activeCat,
      store: selectedStore,
      limit: 100,
    }),
  )

  // Índice estático como fallback offline, para búsquedas de 1 letra, o para filtrar Favoritos globales
  const needsStaticIndex =
    onlyFavs ||
    (Boolean(queryText.trim()) && (!isSupabaseConfigured || (!supabaseSearching && (supabaseResults?.length ?? 0) === 0)))
  const { data: searchIndex, isFetching: searchLoading } = useQuery(
    searchIndexQueryOptions(needsStaticIndex),
  )

  const updateSearch = (patch: Partial<z.infer<typeof storeSearchSchema>>) => {
    void navigate({
      search: (prev) => ({
        ...prev,
        ...patch,
      }),
      replace: true,
    })
  }

  const favIds = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites])

  const rawFilteredItems = useMemo<Array<CatalogItem | SearchIndexItem>>(() => {
    let source: Array<CatalogItem | SearchIndexItem> = []
    let alreadyMatchedByRpc = false

    if (hasQuery && !onlyFavs && supabaseResults && supabaseResults.length > 0) {
      source = supabaseResults
      alreadyMatchedByRpc = true
    } else if (needsStaticIndex && searchIndex) {
      source = searchIndex.items
      if (activeCat !== 'featured' && activeCat !== 'all') {
        source = source.filter((it) => it.cat === activeCat)
      }
    } else if (activeCat === 'featured') {
      source = indexData?.featured ?? []
    } else if (catPartition) {
      source = catPartition.items
    } else {
      source = indexData?.featured ?? []
    }

    const qNorm = norm(queryText)
    const tokens = qNorm ? qNorm.split(' ').filter(Boolean) : []
    const excl = activeExclusionKeywords.map(norm).filter(Boolean)

    const out = source.filter((item) => {
      if (onlyComparable && item.n < 2) return false
      if (onlyDeals && !(item.disc > 0 || item.hp)) return false
      if (onlyFavs && !favIds.has(item.id)) return false
      if (selectedStore !== 'all' && !(selectedStore in item.s)) return false

      const hay = norm(`${item.name} ${item.brand} ${item.ean ?? ''}`)
      if (excl.length > 0 && excl.some((kw) => hay.includes(kw))) return false

      if (!alreadyMatchedByRpc && tokens.length > 0) {
        for (const t of tokens) {
          if (!hay.includes(t)) return false
        }
      }
      return true
    })

    const sorted = [...out]
    sorted.sort((a, b) => {
      switch (sortBy) {
        case 'price_asc':
          return a.min - b.min
        case 'unit_asc':
          return (a.up ?? a.min) - (b.up ?? b.min)
        case 'spread_desc':
          return b.sp - a.sp || b.n - a.n
        case 'discount_desc':
          return b.disc - a.disc || b.sp - a.sp
        default:
          // Si viene rankeado por FTS de Supabase, conservar relevancia pero priorizar comparables
          if (alreadyMatchedByRpc) return 0
          return b.n - a.n || b.sp - a.sp || b.disc - a.disc
      }
    })
    return sorted
  }, [
    hasQuery,
    supabaseResults,
    needsStaticIndex,
    searchIndex,
    activeCat,
    indexData,
    catPartition,
    queryText,
    onlyComparable,
    onlyDeals,
    onlyFavs,
    selectedStore,
    activeExclusionKeywords,
    favIds,
    sortBy,
  ])

  // Hidratación automática de fotos + links cuando se usan ítems compactos del índice estático (offline / favoritos)
  const categoriesToHydrate = useMemo(() => {
    const slugs = new Set<string>()
    for (const item of rawFilteredItems.slice(0, 60)) {
      const firstOffer = Object.values(item.s)[0]
      if (typeof firstOffer === 'number' && item.cat) {
        slugs.add(item.cat)
        if (slugs.size >= 4) break
      }
    }
    return Array.from(slugs)
  }, [rawFilteredItems])

  const hydratedQueries = useQueries({
    queries: categoriesToHydrate.map((slug) => categoryPartitionQueryOptions(slug)),
  })

  const hydratedLookup = useMemo(() => {
    const map = new Map<string, CatalogItem>()
    for (const it of indexData?.featured ?? []) {
      map.set(it.id, it)
    }
    if (catPartition) {
      for (const it of catPartition.items) map.set(it.id, it)
    }
    for (const q of hydratedQueries) {
      if (q.data) {
        for (const it of q.data.items) map.set(it.id, it)
      }
    }
    return map
  }, [indexData, catPartition, hydratedQueries])

  const filteredItems = useMemo<Array<CatalogItem | SearchIndexItem>>(
    () =>
      rawFilteredItems.map((item) => {
        const firstOffer = Object.values(item.s)[0]
        if (typeof firstOffer === 'number') {
          return hydratedLookup.get(item.id) ?? item
        }
        return item
      }),
    [rawFilteredItems, hydratedLookup],
  )

  const columns = useResponsiveColumns()
  const rowCount = Math.ceil(filteredItems.length / columns)
  const listRef = useRef<HTMLDivElement>(null)

  const rowVirtualizer = useWindowVirtualizer({
    count: rowCount,
    estimateSize: () => 390,
    overscan: 3,
    scrollMargin: listRef.current?.offsetTop ?? 0,
  })

  if (indexError) {
    return (
      <Card className="border-rose-200 bg-rose-50/70 dark:border-rose-900 dark:bg-rose-950/30">
        <h2 className="text-base font-bold text-rose-800 dark:text-rose-200">
          No pudimos cargar el catálogo
        </h2>
        <p className="mt-1 text-sm text-rose-700 dark:text-rose-300">
          Verificá tu conexión o ejecutá <code>uv run scraper export-web --web-dir frontend/public</code> en local.
        </p>
      </Card>
    )
  }

  const allCategories = indexData?.categories ?? []
  const quickCategories = allCategories.filter((c) => QUICK_CATEGORY_SLUGS.has(c.slug))
  const activeExtraCategory =
    activeCat !== 'featured' && !QUICK_CATEGORY_SLUGS.has(activeCat)
      ? allCategories.find((c) => c.slug === activeCat)
      : undefined
  const dailyCategories = allCategories.filter((c) => DAILY_SUPERMARKET_SLUGS.has(c.slug))
  const moreCategories = allCategories.filter((c) => !DAILY_SUPERMARKET_SLUGS.has(c.slug))

  const selectCategory = (slug: string | undefined) => {
    updateSearch({ cat: slug })
    setAllCatsOpen(false)
  }

  return (
    <div className="space-y-4">
      {/* Selector de rubros limpio y ordenado (sin carrusel infinito) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => selectCategory(undefined)}
            className={cx(
              'inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-semibold transition',
              activeCat === 'featured'
                ? 'border-teal-700 bg-teal-700 text-white shadow-xs'
                : 'border-slate-200 bg-white text-slate-700 hover:border-teal-500 hover:bg-teal-50/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200',
            )}
          >
            <RiSparkling2Line className="h-4 w-4" />
            <span>Destacados</span>
          </button>

          {quickCategories.map((cat) => {
            const isActive = activeCat === cat.slug
            return (
              <button
                key={cat.slug}
                type="button"
                onClick={() => selectCategory(cat.slug)}
                className={cx(
                  'inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-semibold transition',
                  isActive
                    ? 'border-teal-700 bg-teal-700 text-white shadow-xs'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-teal-500 hover:bg-teal-50/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200',
                )}
              >
                <span>{CATEGORY_EMOJIS[cat.slug] ?? '📦'}</span>
                <span>{cat.label}</span>
              </button>
            )
          })}

          {activeExtraCategory ? (
            <button
              type="button"
              onClick={() => selectCategory(undefined)}
              title="Quitar rubro seleccionado"
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-700 bg-teal-700 px-3.5 py-2 text-sm font-semibold text-white shadow-xs"
            >
              <span>{CATEGORY_EMOJIS[activeExtraCategory.slug] ?? '📦'}</span>
              <span>{activeExtraCategory.label}</span>
              <span className="ml-1 opacity-80">×</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setAllCatsOpen((prev) => !prev)}
            aria-expanded={allCatsOpen}
            className={cx(
              'inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-semibold transition',
              allCatsOpen
                ? 'border-teal-600 bg-teal-50 text-teal-900 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                : 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100',
            )}
          >
            <RiLayoutGridLine className="h-4 w-4" />
            <span>Todos los rubros ({allCategories.length})</span>
            {allCatsOpen ? <RiArrowUpSLine className="h-4 w-4" /> : <RiArrowDownSLine className="h-4 w-4" />}
          </button>
        </div>

        {/* Grilla desplegable clara agrupada en 2 secciones */}
        {allCatsOpen ? (
          <Card className="space-y-4 border-teal-200/80 p-4 shadow-md dark:border-teal-900/60">
            <div>
              <p className="mb-2.5 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Supermercado diario
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {dailyCategories.map((cat) => {
                  const isActive = activeCat === cat.slug
                  return (
                    <button
                      key={cat.slug}
                      type="button"
                      onClick={() => selectCategory(cat.slug)}
                      className={cx(
                        'flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition',
                        isActive
                          ? 'border-teal-600 bg-teal-50 text-teal-900 ring-1 ring-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                          : 'border-slate-200 bg-white text-slate-800 hover:border-teal-400 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800',
                      )}
                    >
                      <span className="text-xl leading-none">{CATEGORY_EMOJIS[cat.slug] ?? '📦'}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{cat.label}</p>
                        <p className="text-xs tabular-nums text-slate-500">
                          {cat.count.toLocaleString('es-AR')} productos
                        </p>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {moreCategories.length > 0 ? (
              <div className="border-t border-slate-100 pt-3.5 dark:border-slate-800">
                <p className="mb-2.5 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Bebés, Mascotas, Hogar y Más
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                  {moreCategories.map((cat) => {
                    const isActive = activeCat === cat.slug
                    return (
                      <button
                        key={cat.slug}
                        type="button"
                        onClick={() => selectCategory(cat.slug)}
                        className={cx(
                          'flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition',
                          isActive
                            ? 'border-teal-600 bg-teal-50 text-teal-900 ring-1 ring-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                            : 'border-slate-200 bg-white text-slate-800 hover:border-teal-400 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800',
                        )}
                      >
                        <span className="text-xl leading-none">{CATEGORY_EMOJIS[cat.slug] ?? '📦'}</span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">{cat.label}</p>
                          <p className="text-xs tabular-nums text-slate-500">
                            {cat.count.toLocaleString('es-AR')} productos
                          </p>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}
          </Card>
        ) : null}
      </div>

      {/* Toolbar de filtros y ordenamiento (sincronizados en URL por TanStack Router) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {indexLoading || catLoading || searchLoading || supabaseSearching
              ? 'Buscando productos…'
              : `${filteredItems.length.toLocaleString('es-AR')} productos`}
          </span>

          {queryText ? (
            <Badge variant="default">
              Búsqueda: “{queryText}”
              <button
                type="button"
                onClick={() => updateSearch({ q: undefined })}
                className="ml-1 font-bold"
              >
                ×
              </button>
            </Badge>
          ) : null}

          <button
            type="button"
            onClick={() => updateSearch({ comparable: !onlyComparable || undefined })}
            className={cx(
              'rounded-full border px-3 py-1 text-xs font-semibold transition',
              onlyComparable
                ? 'border-teal-600 bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                : 'border-slate-200 text-slate-600 hover:border-teal-500 dark:border-slate-700 dark:text-slate-300',
            )}
          >
            Comparables (2+ súpers)
          </button>

          <button
            type="button"
            onClick={() => updateSearch({ deals: !onlyDeals || undefined })}
            className={cx(
              'rounded-full border px-3 py-1 text-xs font-semibold transition',
              onlyDeals
                ? 'border-rose-600 bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                : 'border-slate-200 text-slate-600 hover:border-rose-400 dark:border-slate-700 dark:text-slate-300',
            )}
          >
            En oferta
          </button>

          <button
            type="button"
            onClick={() => updateSearch({ favs: !onlyFavs || undefined })}
            className={cx(
              'inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition',
              onlyFavs
                ? 'border-rose-600 bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                : 'border-slate-200 text-slate-600 hover:border-rose-400 dark:border-slate-700 dark:text-slate-300',
            )}
          >
            <RiHeartFill className="h-3.5 w-3.5 text-rose-500" />
            <span>Favoritos ({favorites.length})</span>
          </button>
        </div>

        <select
          value={sortBy}
          onChange={(e) =>
            updateSearch({ sort: e.target.value as z.infer<typeof storeSearchSchema>['sort'] })
          }
          aria-label="Ordenar productos"
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <option value="relevance">Ordenar: Más comparables</option>
          <option value="price_asc">Menor precio</option>
          <option value="unit_asc">Menor $/kg o $/L</option>
          <option value="spread_desc">Mayor diferencia entre súpers</option>
          <option value="discount_desc">Mayor descuento</option>
        </select>
      </div>

      {/* Grilla virtualizada con TanStack Virtual (60 fps sobre miles de SKUs) */}
      {filteredItems.length === 0 && !indexLoading && !catLoading && !searchLoading && !supabaseSearching ? (
        <Card className="py-12 text-center">
          <p className="text-base font-bold text-slate-800 dark:text-slate-200">
            No encontramos productos con esos filtros
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Probá limpiar la búsqueda o elegir otra categoría arriba.
          </p>
          <button
            type="button"
            onClick={() =>
              updateSearch({
                q: undefined,
                store: undefined,
                comparable: undefined,
                deals: undefined,
                favs: undefined,
              })
            }
            className="mt-4 rounded-xl bg-teal-700 px-4 py-2 text-xs font-semibold text-white"
          >
            Restablecer filtros
          </button>
        </Card>
      ) : (
        <div ref={listRef} className="relative w-full" style={{ height: `${rowVirtualizer.getTotalSize()}px` }}>
          {rowVirtualizer.getVirtualItems().map((virtualRow) => {
            const start = virtualRow.index * columns
            const rowItems = filteredItems.slice(start, start + columns)
            return (
              <div
                key={virtualRow.key}
                data-index={virtualRow.index}
                ref={rowVirtualizer.measureElement}
                className="absolute top-0 left-0 grid w-full gap-4 pb-4"
                style={{
                  transform: `translateY(${virtualRow.start - rowVirtualizer.options.scrollMargin}px)`,
                  gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                }}
              >
                {rowItems.map((item) => (
                  <ProductCard
                    key={item.id}
                    item={item}
                    trend={item.ean ? analytics?.product_trends?.[item.ean] : undefined}
                  />
                ))}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
