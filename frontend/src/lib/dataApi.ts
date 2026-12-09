import { queryOptions } from '@tanstack/react-query'
import type {
  AnalyticsPayload,
  CatalogIndex,
  CategoryPartition,
  QualityPayload,
  SearchIndexPayload,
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
