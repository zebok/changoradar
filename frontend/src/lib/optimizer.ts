import { ALL_STORE_KEYS, norm, storeInfo } from '@/lib/format'
import type { CartEntry, SearchIndexItem } from '@/types/catalog'

const STOPWORDS = new Set(['de', 'la', 'el', 'en', 'con', 'sin', 'x', 'para', 'del', 'los', 'las', 'un', 'una'])

export function searchCatalogItems(
  items: SearchIndexItem[],
  query: string,
  options?: {
    store?: string
    category?: string
    onlyComparable?: boolean
    onlyDeals?: boolean
    excludedKeywords?: string[]
    limit?: number
  },
): SearchIndexItem[] {
  const qNorm = norm(query)
  const tokens = qNorm ? qNorm.split(' ').filter((w) => w.length > 1 && !STOPWORDS.has(w)) : []
  const effectiveTokens = tokens.length ? tokens : qNorm ? [qNorm] : []

  const results: SearchIndexItem[] = []
  const excl = (options?.excludedKeywords ?? []).map(norm).filter(Boolean)

  for (const item of items) {
    if (options?.category && options.category !== 'all' && item.cat !== options.category) continue
    if (options?.store && options.store !== 'all' && item.s[options.store] == null) continue
    if (options?.onlyComparable && item.n < 2) continue
    if (options?.onlyDeals && !(item.disc > 0 || item.hp)) continue

    const hay = norm(`${item.name} ${item.brand} ${item.ean ?? ''}`)
    if (excl.length > 0 && excl.some((kw) => hay.includes(kw))) continue

    if (effectiveTokens.length > 0) {
      let ok = true
      for (const t of effectiveTokens) {
        if (!hay.includes(t)) {
          ok = false
          break
        }
      }
      if (!ok) continue
    }
    results.push(item)
  }

  return options?.limit ? results.slice(0, options.limit) : results
}

export interface OptimizedCartLine {
  entry: CartEntry
  matchedName: string | null
  matchedId: string | null
  matchedCat: string | null
  bestStore: string | null
  unitPrice: number | null
  subtotal: number | null
  storePrices: Record<string, number>
}

export interface StoreSubsetStrategy {
  stores: string[]
  totalCost: number
  itemsCovered: number
  totalItems: number
  coveragePct: number
  missing: string[]
  perStoreTotals: Record<string, { cost: number; count: number }>
}

export interface CartOptimizationResult {
  lines: OptimizedCartLine[]
  storeTotals: Record<string, { total: number; covered: number; missing: string[] }>
  bestSingle: StoreSubsetStrategy | null
  bestTwoStores: StoreSubsetStrategy | null
  bestSplit: StoreSubsetStrategy | null
  savingsTwoVsSingle: number
  savingsSplitVsSingle: number
}

/**
 * Optimizador exacto multi-supermercado.
 * Como son 6 cadenas, enumerar todos los subconjuntos (2^6 - 1 = 63) es exacto y toma <1ms.
 */
export function optimizeCartExact(
  cart: CartEntry[],
  searchItems: SearchIndexItem[],
  allowedStores: string[] = [...ALL_STORE_KEYS],
): CartOptimizationResult {
  const activeStores = allowedStores.length ? allowedStores : [...ALL_STORE_KEYS]
  const byId = new Map<string, SearchIndexItem>()
  for (const it of searchItems) byId.set(it.id, it)

  const lines: OptimizedCartLine[] = []
  const storeTotals: Record<string, { total: number; covered: number; missing: string[] }> = {}
  for (const s of activeStores) {
    storeTotals[s] = { total: 0, covered: 0, missing: [] }
  }

  for (const entry of cart) {
    const direct = entry.id ? byId.get(entry.id) : undefined
    const candidates = direct
      ? [direct]
      : searchCatalogItems(searchItems, entry.query, { limit: 40 })

    const storePrices: Record<string, number> = {}
    let bestStore: string | null = null
    let bestUnitPrice: number | null = null
    let matchedName: string | null = direct?.name ?? null
    let matchedId: string | null = direct?.id ?? null
    let matchedCat: string | null = direct?.cat ?? null

    for (const s of activeStores) {
      let minP: number | null = null
      let bestCand: SearchIndexItem | null = null
      for (const cand of candidates) {
        const p = cand.s[s]
        if (p != null && (minP == null || p < minP)) {
          minP = p
          bestCand = cand
        }
      }
      if (minP != null) {
        storePrices[s] = minP
        const lineTotal = Math.round(minP * entry.qty * 100) / 100
        storeTotals[s].total = Math.round((storeTotals[s].total + lineTotal) * 100) / 100
        storeTotals[s].covered += 1

        if (bestUnitPrice == null || minP < bestUnitPrice) {
          bestUnitPrice = minP
          bestStore = s
          if (bestCand) {
            matchedName = bestCand.name
            matchedId = bestCand.id
            matchedCat = bestCand.cat
          }
        }
      } else {
        storeTotals[s].missing.push(entry.query)
      }
    }

    lines.push({
      entry,
      matchedName,
      matchedId,
      matchedCat,
      bestStore,
      unitPrice: bestUnitPrice,
      subtotal: bestUnitPrice != null ? Math.round(bestUnitPrice * entry.qty * 100) / 100 : null,
      storePrices,
    })
  }

  const evalSubset = (subset: string[]): StoreSubsetStrategy => {
    let totalCost = 0
    let itemsCovered = 0
    const missing: string[] = []
    const perStoreTotals: Record<string, { cost: number; count: number }> = {}
    for (const s of subset) perStoreTotals[s] = { cost: 0, count: 0 }

    for (const line of lines) {
      let bestS: string | null = null
      let bestP: number | null = null
      for (const s of subset) {
        const p = line.storePrices[s]
        if (p != null && (bestP == null || p < bestP)) {
          bestP = p
          bestS = s
        }
      }
      if (bestS != null && bestP != null) {
        const sub = Math.round(bestP * line.entry.qty * 100) / 100
        totalCost = Math.round((totalCost + sub) * 100) / 100
        itemsCovered += 1
        perStoreTotals[bestS].cost = Math.round((perStoreTotals[bestS].cost + sub) * 100) / 100
        perStoreTotals[bestS].count += 1
      } else {
        missing.push(line.entry.query)
      }
    }

    return {
      stores: subset.filter((s) => perStoreTotals[s].count > 0),
      totalCost,
      itemsCovered,
      totalItems: cart.length,
      coveragePct: cart.length > 0 ? Math.round((itemsCovered / cart.length) * 1000) / 10 : 0,
      missing,
      perStoreTotals,
    }
  }

  const rankBetter = (a: StoreSubsetStrategy | null, b: StoreSubsetStrategy): StoreSubsetStrategy => {
    if (!a) return b
    if (b.itemsCovered !== a.itemsCovered) return b.itemsCovered > a.itemsCovered ? b : a
    if (b.totalCost !== a.totalCost) return b.totalCost < a.totalCost ? b : a
    return b.stores.length < a.stores.length ? b : a
  }

  let bestSingle: StoreSubsetStrategy | null = null
  let bestTwoStores: StoreSubsetStrategy | null = null
  let bestSplit: StoreSubsetStrategy | null = null

  if (cart.length > 0) {
    const n = activeStores.length
    const maxMask = 1 << n
    for (let mask = 1; mask < maxMask; mask++) {
      const subset: string[] = []
      for (let i = 0; i < n; i++) {
        if (mask & (1 << i)) subset.push(activeStores[i])
      }
      const strat = evalSubset(subset)
      if (strat.itemsCovered === 0) continue

      if (subset.length === 1) bestSingle = rankBetter(bestSingle, strat)
      if (subset.length <= 2) bestTwoStores = rankBetter(bestTwoStores, strat)
      bestSplit = rankBetter(bestSplit, strat)
    }
  }

  const savingsTwoVsSingle =
    bestSingle && bestTwoStores && bestTwoStores.itemsCovered >= bestSingle.itemsCovered
      ? Math.max(0, Math.round((bestSingle.totalCost - bestTwoStores.totalCost) * 100) / 100)
      : 0

  const savingsSplitVsSingle =
    bestSingle && bestSplit && bestSplit.itemsCovered >= bestSingle.itemsCovered
      ? Math.max(0, Math.round((bestSingle.totalCost - bestSplit.totalCost) * 100) / 100)
      : 0

  return {
    lines,
    storeTotals,
    bestSingle,
    bestTwoStores,
    bestSplit,
    savingsTwoVsSingle,
    savingsSplitVsSingle,
  }
}

export type PromoType =
  | '2do_al_70'
  | '2do_al_80'
  | '2do_al_50'
  | '3x2'
  | '4x3'
  | 'direct_pct'
  | 'none'

export interface PromoEvaluationResult {
  promoLabel: string
  unitsRequired: number
  totalOutlay: number
  effectiveUnitPrice: number
  effectiveDiscountPct: number
  verdict: 'oportunidad' | 'justo' | 'cazabobos' | 'sin_referencia'
  verdictLabel: string
  explanation: string
  marketMin: number | null
  marketMedian: number | null
  marketMax: number | null
  cheapestStore: string | null
  matchesCount: number
  diffVsMinPct: number | null
  diffVsMedianPct: number | null
}

export function evaluateArgentinePromo(params: {
  productQuery: string
  listPrice: number
  promoType: PromoType
  directPct?: number
  bankCashbackPct?: number
  searchItems: SearchIndexItem[]
}): PromoEvaluationResult {
  const { productQuery, listPrice, promoType, directPct = 0, bankCashbackPct = 0, searchItems } = params

  let unitsRequired = 1
  let promoFactor = 1
  let promoLabel = 'Sin promo'

  switch (promoType) {
    case '2do_al_70':
      unitsRequired = 2
      promoFactor = 1.3 / 2
      promoLabel = '2do al 70%'
      break
    case '2do_al_80':
      unitsRequired = 2
      promoFactor = 1.2 / 2
      promoLabel = '2do al 80%'
      break
    case '2do_al_50':
      unitsRequired = 2
      promoFactor = 1.5 / 2
      promoLabel = '2do al 50%'
      break
    case '3x2':
      unitsRequired = 3
      promoFactor = 2 / 3
      promoLabel = '3x2'
      break
    case '4x3':
      unitsRequired = 4
      promoFactor = 3 / 4
      promoLabel = '4x3'
      break
    case 'direct_pct':
      unitsRequired = 1
      promoFactor = 1 - Math.min(Math.max(directPct, 0), 95) / 100
      promoLabel = `${directPct}% off directo`
      break
    case 'none':
      unitsRequired = 1
      promoFactor = 1
      promoLabel = 'Precio regular'
      break
  }

  const bankFactor = 1 - Math.min(Math.max(bankCashbackPct, 0), 70) / 100
  const effectiveUnitPrice = Math.round(listPrice * promoFactor * bankFactor * 100) / 100
  const totalOutlay = Math.round(effectiveUnitPrice * unitsRequired * 100) / 100
  const effectiveDiscountPct = Math.round((1 - effectiveUnitPrice / listPrice) * 1000) / 10

  const matches = searchCatalogItems(searchItems, productQuery, { limit: 60 })
  const allPrices: Array<{ store: string; price: number }> = []
  for (const item of matches) {
    for (const [st, p] of Object.entries(item.s)) {
      allPrices.push({ store: st, price: p })
    }
  }

  if (allPrices.length === 0) {
    return {
      promoLabel,
      unitsRequired,
      totalOutlay,
      effectiveUnitPrice,
      effectiveDiscountPct,
      verdict: 'sin_referencia',
      verdictLabel: 'Sin referencia suficiente',
      explanation: 'No encontramos coincidencias exactas en el catálogo para comparar contra el mercado.',
      marketMin: null,
      marketMedian: null,
      marketMax: null,
      cheapestStore: null,
      matchesCount: 0,
      diffVsMinPct: null,
      diffVsMedianPct: null,
    }
  }

  allPrices.sort((a, b) => a.price - b.price)
  const marketMin = allPrices[0].price
  const cheapestStore = allPrices[0].store
  const marketMax = allPrices[allPrices.length - 1].price
  const mid = Math.floor(allPrices.length / 2)
  const marketMedian =
    allPrices.length % 2 === 0
      ? Math.round(((allPrices[mid - 1].price + allPrices[mid].price) / 2) * 100) / 100
      : allPrices[mid].price

  const diffVsMinPct = Math.round(((effectiveUnitPrice - marketMin) / marketMin) * 1000) / 10
  const diffVsMedianPct = Math.round(((effectiveUnitPrice - marketMedian) / marketMedian) * 1000) / 10

  let verdict: PromoEvaluationResult['verdict']
  let verdictLabel: string
  let explanation: string

  if (diffVsMinPct <= 3 || diffVsMedianPct <= -10) {
    verdict = 'oportunidad'
    verdictLabel = '¡Conviene de verdad!'
    explanation = `Tu precio efectivo queda ${diffVsMedianPct <= 0 ? `${Math.abs(diffVsMedianPct)}% debajo` : `${diffVsMedianPct}% encima`} de la mediana del mercado (${storeInfo(cheapestStore).name} tiene el mínimo en $${Math.round(marketMin).toLocaleString('es-AR')}).`
  } else if (diffVsMinPct <= 15 && diffVsMedianPct <= 5) {
    verdict = 'justo'
    verdictLabel = 'Precio razonable'
    explanation = `Está alineado con el mercado, aunque en ${storeInfo(cheapestStore).name} se consigue a $${Math.round(marketMin).toLocaleString('es-AR')} sin atarte a llevar ${unitsRequired} unidades.`
  } else {
    verdict = 'cazabobos'
    verdictLabel = '¡Ojo! Promo Cazabobos'
    explanation = `Incluso con "${promoLabel}" pagás un ${diffVsMinPct}% más caro que en ${storeInfo(cheapestStore).name} ($${Math.round(marketMin).toLocaleString('es-AR')}). Inflaron el precio de lista.`
  }

  return {
    promoLabel,
    unitsRequired,
    totalOutlay,
    effectiveUnitPrice,
    effectiveDiscountPct,
    verdict,
    verdictLabel,
    explanation,
    marketMin,
    marketMedian,
    marketMax,
    cheapestStore,
    matchesCount: matches.length,
    diffVsMinPct,
    diffVsMedianPct,
  }
}

export function buildWhatsAppSummary(result: CartOptimizationResult): string {
  const lines: string[] = ['🛒 *Mi Changuito — ChangoRadar*', '']
  if (result.bestSingle) {
    lines.push(
      `🏪 *En 1 solo súper:* ${storeInfo(result.bestSingle.stores[0] ?? '').name} — *$${Math.round(result.bestSingle.totalCost).toLocaleString('es-AR')}* (${result.bestSingle.itemsCovered}/${result.bestSingle.totalItems} ítems)`,
    )
  }
  if (result.bestTwoStores && result.bestTwoStores.stores.length === 2 && result.savingsTwoVsSingle > 0) {
    const names = result.bestTwoStores.stores.map((s) => storeInfo(s).name).join(' + ')
    lines.push(
      `🤝 *En 2 súpers (${names}):* *$${Math.round(result.bestTwoStores.totalCost).toLocaleString('es-AR')}* (ahorrás $${Math.round(result.savingsTwoVsSingle).toLocaleString('es-AR')})`,
    )
  }
  if (result.bestSplit && result.savingsSplitVsSingle > 0) {
    lines.push(
      `⚡ *Compra partida óptima:* *$${Math.round(result.bestSplit.totalCost).toLocaleString('es-AR')}* (ahorrás $${Math.round(result.savingsSplitVsSingle).toLocaleString('es-AR')})`,
    )
  }
  lines.push('', '*Detalle por producto:*')
  for (const ln of result.lines) {
    const st = ln.bestStore ? storeInfo(ln.bestStore).name : 'Sin match'
    const pr = ln.subtotal != null ? `$${Math.round(ln.subtotal).toLocaleString('es-AR')}` : '—'
    lines.push(`• ${ln.entry.qty}× ${ln.matchedName ?? ln.entry.query} → ${st} (${pr})`)
  }
  lines.push('', 'Armado gratis en https://zebok.github.io/changoradar/')
  return lines.join('\n')
}
