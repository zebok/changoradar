import { queryOptions } from '@tanstack/react-query'
import { isSupabaseConfigured, supabase } from '@/lib/supabase'
import type {
  AnalyticsPayload,
  CatalogIndex,
  CatalogItem,
  CategoryPartition,
  QualityPayload,
  SearchIndexPayload,
  StoreOffer,
} from '@/types/catalog'

function dataUrl(relPath: string): string {
  const base = import.meta.env.BASE_URL || '/'
  const cleanBase = base.endsWith('/') ? base : `${base}/`
  return `${cleanBase}data/${relPath}`
}

async function fetchJSON<T>(relPath: string): Promise<T> {
  const res = await fetch(dataUrl(relPath))
  if (!res.ok) {
    throw new Error(`No se pudo cargar ${relPath} (HTTP ${res.status})`)
  }
  return (await res.json()) as T
}

interface BuscarProductosRpcRow {
  product_key: string
  ean: string | null
  name: string
  brand: string | null
  macro_category: string | null
  unit_measure: string | null
  image_url: string | null
  er_match_method: string | null
  stores_count: number
  min_price: number | string
  max_price: number | string
  spread_pct: number | string | null
  best_store: string
  best_unit_price: number | string | null
  max_discount: number | string | null
  stores: Record<string, StoreOffer> | null
}

export function mapRpcRowToCatalogItem(row: BuscarProductosRpcRow): CatalogItem {
  const normalizedId = row.product_key.replace(/^(ean|sku):/, '')
  const storesMap: Record<string, StoreOffer> = {}
  let hasPromo = false
  for (const [stKey, rawOffer] of Object.entries(row.stores ?? {})) {
    if (!rawOffer || typeof rawOffer !== 'object') continue
    const price = Number(rawOffer.p)
    if (!Number.isFinite(price)) continue
    if (rawOffer.pl) hasPromo = true
    storesMap[stKey] = {
      p: price,
      lp: rawOffer.lp != null ? Number(rawOffer.lp) : undefined,
      d: rawOffer.d != null ? Number(rawOffer.d) : undefined,
      pl: rawOffer.pl ?? undefined,
      up: rawOffer.up != null ? Number(rawOffer.up) : undefined,
      url: rawOffer.url ?? undefined,
    }
  }
  const minP = Number(row.min_price)
  const maxP = Number(row.max_price)
  const bestUp = row.best_unit_price != null ? Number(row.best_unit_price) : minP

  return {
    id: normalizedId,
    name: row.name,
    brand: row.brand ?? '',
    cat: row.macro_category ?? 'otros',
    u: row.unit_measure ?? '$/item',
    up: Number.isFinite(bestUp) ? bestUp : minP,
    min: minP,
    max: maxP,
    sp: row.spread_pct != null ? Number(row.spread_pct) : 0,
    disc: row.max_discount != null ? Number(row.max_discount) : 0,
    best: row.best_store,
    n: Number(row.stores_count) || Object.keys(storesMap).length,
    s: storesMap,
    hp: hasPromo || undefined,
    ean: row.ean ?? undefined,
    img: row.image_url ?? undefined,
  }
}

export async function searchProductsViaSupabase(params: {
  query: string
  category?: string
  stores?: string[]
  maxPrice?: number
  limit?: number
}): Promise<CatalogItem[]> {
  if (!supabase || !params.query.trim()) return []
  const catArg =
    params.category && params.category !== 'featured' && params.category !== 'all'
      ? params.category
      : null
  const storesArg = params.stores && params.stores.length > 0 ? params.stores : null

  const { data, error } = await supabase.rpc('buscar_productos', {
    p_query: params.query.trim(),
    p_category: catArg,
    p_stores: storesArg,
    p_max_price: params.maxPrice ?? null,
    p_limit: params.limit ?? 80,
  })
  if (error || !Array.isArray(data)) {
    return []
  }
  return (data as BuscarProductosRpcRow[]).map(mapRpcRowToCatalogItem)
}

export const supabaseSearchQueryOptions = (params: {
  query: string
  category?: string
  store?: string
  limit?: number
}) => {
  const cleanQ = params.query.trim()
  const stores = params.store && params.store !== 'all' ? [params.store] : undefined
  return queryOptions({
    queryKey: ['supabase-search', cleanQ, params.category ?? 'all', params.store ?? 'all', params.limit ?? 80],
    queryFn: () =>
      searchProductsViaSupabase({
        query: cleanQ,
        category: params.category,
        stores,
        limit: params.limit ?? 80,
      }),
    enabled: isSupabaseConfigured && cleanQ.length >= 2,
    staleTime: 1000 * 60 * 5,
    gcTime: 1000 * 60 * 15,
  })
}

export const catalogIndexQueryOptions = () =>
  queryOptions({
    queryKey: ['catalog-index'],
    queryFn: () => fetchJSON<CatalogIndex>('catalog-index.json'),
    staleTime: 1000 * 60 * 15,
    gcTime: 1000 * 60 * 60,
  })

export const categoryPartitionQueryOptions = (slug: string) =>
  queryOptions({
    queryKey: ['category-partition', slug],
    queryFn: () => fetchJSON<CategoryPartition>(`categories/${slug}.json`),
    enabled: Boolean(slug) && slug !== 'featured',
    staleTime: 1000 * 60 * 30,
    gcTime: 1000 * 60 * 60,
  })

export const searchIndexQueryOptions = (enabled = true) =>
  queryOptions({
    queryKey: ['search-index'],
    queryFn: () => fetchJSON<SearchIndexPayload>('search-index.json'),
    enabled,
    staleTime: 1000 * 60 * 30,
    gcTime: 1000 * 60 * 60,
  })

export const analyticsQueryOptions = () =>
  queryOptions({
    queryKey: ['analytics'],
    queryFn: () => fetchJSON<AnalyticsPayload>('analytics.json'),
    staleTime: 1000 * 60 * 15,
  })

export const qualityQueryOptions = () =>
  queryOptions({
    queryKey: ['quality'],
    queryFn: () => fetchJSON<QualityPayload>('quality.json'),
    staleTime: 1000 * 60 * 15,
  })
