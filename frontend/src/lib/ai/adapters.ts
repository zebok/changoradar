import type { ConnectConnectionAdapter } from '@tanstack/ai-react'
import { searchProductsViaSupabase } from '@/lib/dataApi'
import { fmtARS, norm, storeInfo } from '@/lib/format'
import { type PromoType, evaluateArgentinePromo, optimizeCartExact, searchCatalogItems } from '@/lib/optimizer'
import { isSupabaseConfigured, supabase } from '@/lib/supabase'
import type { CartEntry, CatalogItem, SearchIndexItem } from '@/types/catalog'

export interface ChanguiRichPayload {
  items: CatalogItem[]
  suggestedCart: CartEntry[]
  summaryBadge?: string
}

export interface DeterministicContext {
  getItems: () => SearchIndexItem[]
  getLatestDt: () => string
  getExclusions: () => string[]
  onRichResults?: (messageId: string, payload: ChanguiRichPayload) => void
}

const KNOWN_STORES = ['carrefour', 'coto', 'dia', 'disco', 'jumbo', 'vea'] as const

const CONVERSATIONAL_STOPWORDS = new Set([
  'hola', 'changui', 'che', 'buenas', 'buen', 'decime', 'decis', 'podes', 'podrias',
  'quiero', 'necesito', 'comprar', 'buscar', 'buscame', 'busca', 'mostrame', 'muestra',
  'pasame', 'dame', 'ver', 'donde', 'esta', 'estan', 'hay', 'tienen', 'tenes', 'cual',
  'cuales', 'que', 'es', 'son', 'conviene', 'conveniente', 'sale', 'salen', 'cuesta',
  'cuestan', 'precio', 'precios', 'cuanto', 'mas', 'menos', 'barato', 'barata', 'baratos',
  'baratas', 'economico', 'economica', 'economicos', 'economicas', 'mejor', 'mejores',
  'caro', 'cara', 'oferta', 'ofertas', 'descuento', 'descuentos', 'promo', 'promos',
  'promocion', 'comparar', 'compara', 'comparame', 'comparacion', 'super', 'supermercado',
  'supermercados', 'cadena', 'cadenas', 'por', 'favor', 'gracias', 'la', 'el', 'los', 'las',
  'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'en', 'para', 'con', 'me', 'te', 'lo',
  'se', 'mi', 'tu', 'su', 'hoy', 'ahora', 'actual', 'actuales', 'lista', 'changuito',
  'rinde', 'rendidor', 'rendidora', 'kilo', 'litro', 'unitario', 'conseguir', 'consigo',
  'encuentro', 'encontrar', 'venden', 'vende', 'trae', 'opciones', 'opcion', 'producto',
  'productos', 'algo', 'todo', 'todos', 'todas',
])

function extractLastUserText(messages: Array<unknown>): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as {
      role?: string
      content?: string
      parts?: Array<{ type?: string; content?: string }>
    }
    if (m?.role !== 'user') continue
    if (typeof m.content === 'string' && m.content.trim()) return m.content.trim()
    if (Array.isArray(m.parts)) {
      const text = m.parts
        .filter((p) => p?.type === 'text' && typeof p.content === 'string')
        .map((p) => p.content)
        .join(' ')
        .trim()
      if (text) return text
    }
  }
  return ''
}

function searchIndexToCatalogItem(it: SearchIndexItem): CatalogItem {
  const storesMap: CatalogItem['s'] = {}
  for (const [k, p] of Object.entries(it.s)) {
    storesMap[k] = { p }
  }
  return {
    id: it.id,
    name: it.name,
    brand: it.brand,
    cat: it.cat,
    u: it.u,
    up: it.up ?? it.min,
    min: it.min,
    max: it.max,
    sp: it.sp,
    disc: it.disc,
    best: it.best,
    n: it.n,
    s: storesMap,
    hp: it.hp,
    ean: it.ean,
  }
}

export interface ParsedPromoIntent {
  query: string
  listPrice: number
  promoType: 'direct' | '2do_50' | '2do_70' | '2do_80' | '2x1' | '3x2' | '4x3'
  directPct: number
  bankPct: number
}

function parsePromoIntent(raw: string): ParsedPromoIntent | null {
  const n = norm(raw)
  const priceMatch = raw.match(/\$\s*([\d.,]+)/) ?? raw.match(/\ba\s+([\d]{3,6})\b/i)
  const promoPatterns: Array<[RegExp, ParsedPromoIntent['promoType']]> = [
    [/\b2do\s*(?:al\s*)?70\b/, '2do_70'],
    [/\b2do\s*(?:al\s*)?50\b/, '2do_50'],
    [/\b2do\s*(?:al\s*)?80\b/, '2do_80'],
    [/\b2\s*x\s*1\b/, '2x1'],
    [/\b3\s*x\s*2\b/, '3x2'],
    [/\b4\s*x\s*3\b/, '4x3'],
  ]
  let promoType: ParsedPromoIntent['promoType'] | null = null
  for (const [re, kind] of promoPatterns) {
    if (re.test(n)) {
      promoType = kind
      break
    }
  }
  const directMatch = n.match(/\b(\d{1,2})\s*%\s*(?:off|descuento|menos)?\b/)
  if (!priceMatch || (!promoType && !directMatch)) return null

  const cleanNum = priceMatch[1].replace(/\./g, '').replace(',', '.')
  const listPrice = Number(cleanNum)
  if (!Number.isFinite(listPrice) || listPrice < 50) return null

  const bankMatch = n.match(/\b(\d{1,2})\s*%\s*(?:banco|reintegro|modo|mp|galicia|santander|bbva|nacion|provincia|cuenta dni)\b/)
  const bankPct = bankMatch ? Number(bankMatch[1]) : 0
  const directPct = !promoType && directMatch ? Number(directMatch[1]) : 0

  const stripped = n
    .replace(/\b2do\s*(?:al\s*)?(?:50|70|80)\b/g, ' ')
    .replace(/\b[234]\s*x\s*[123]\b/g, ' ')
    .replace(/\b\d+\s*%\b/g, ' ')
    .replace(/\b\d{3,7}\b/g, ' ')
  const tokens = stripped.split(/\s+/).filter((t) => t.length >= 2 && !CONVERSATIONAL_STOPWORDS.has(t))
  const query = tokens.join(' ').trim()
  if (query.length < 2) return null

  return {
    query,
    listPrice,
    promoType: promoType ?? 'direct',
    directPct,
    bankPct,
  }
}

function parseListQuery(raw: string): CartEntry[] | null {
  const n = norm(raw)
  const looksLikeList =
    raw.includes(',') ||
    raw.includes('\n') ||
    /\b(changuito|lista|compra|armame|armar|presupuesto|necesito comprar)\b/.test(n)
  if (!looksLikeList) return null

  const cleaned = raw
    .replace(/^.*?(?:con|lista:?|changuito:?|comprar:?|armame|armar)\s+/i, '')
    .replace(/\b(?:por favor|gracias|mas barato|más barato|donde conviene|dónde conviene)\b/gi, '')

  const parts = cleaned
    .split(/,|\n|\by\b/i)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2)

  if (parts.length < 2) return null

  return parts.slice(0, 15).map((part) => {
    const qtyMatch = part.match(/^(\d+)\s*(?:x\s*)?(.+)$/i)
    if (qtyMatch) {
      return { id: null, query: qtyMatch[2].trim(), qty: Math.min(20, Math.max(1, Number(qtyMatch[1]))) }
    }
    return { id: null, query: part, qty: 1 }
  })
}

export interface ParsedProductSearch {
  cleanQuery: string
  storeFilter: string | null
  sortBy: 'price_asc' | 'unit_asc' | 'discount_desc' | 'comparable'
  onlyDeals: boolean
}

export function parseProductSearchIntent(raw: string): ParsedProductSearch {
  const n = norm(raw)

  let storeFilter: string | null = null
  for (const st of KNOWN_STORES) {
    if (new RegExp(`\\b(?:en|de)\\s+${st}\\b`).test(n) || new RegExp(`\\b${st}\\b`).test(n)) {
      // Solo tratar "dia" como cadena si viene con "en dia" o "super dia" (para no confundir con "buen dia")
      if (st === 'dia' && !/\b(?:en|de|super|supermercado)\s+dia\b/.test(n)) continue
      storeFilter = st
      break
    }
  }

  const wantsUnit = /\b(por kilo|por litro|rinde|rendidor|rendidora|precio unitario|\/kg|\/l)\b/.test(n)
  const onlyDeals = /\b(en oferta|oferta|ofertas|descuento|promo|promos)\b/.test(n)
  const wantsCheapest = /\b(barato|barata|baratos|baratas|economico|economica|menor precio)\b/.test(n)
  const wantsCompare = /\b(comparar|compara|comparame|diferencia|brecha|donde conviene)\b/.test(n)

  const sortBy: ParsedProductSearch['sortBy'] = wantsUnit
    ? 'unit_asc'
    : onlyDeals
      ? 'discount_desc'
      : wantsCheapest
        ? 'price_asc'
        : wantsCompare
          ? 'comparable'
          : 'price_asc'

  const tokens = n
    .split(/\s+/)
    .filter((tok) => {
      if (!tok) return false
      if (storeFilter && tok === storeFilter) return false
      if (CONVERSATIONAL_STOPWORDS.has(tok)) return false
      // Mantener gramajes/talles clave como "1kg", "500g", "xg", "xxg", "000"
      return tok.length >= 2 || /^\d+$/.test(tok)
    })

  const cleanQuery = tokens.join(' ').trim() || n.trim()
  return { cleanQuery, storeFilter, sortBy, onlyDeals }
}

async function buildGroundedReply(
  userPrompt: string,
  ctx: DeterministicContext,
): Promise<{
  text: string
  rich: ChanguiRichPayload
}> {
  const localItems = ctx.getItems()
  const dt = ctx.getLatestDt()
  const exclusions = ctx.getExclusions().map(norm).filter(Boolean)

  // 1. Detectar evaluación de promoción ("conviene leche serenisima a $2500 con 2do al 70%?")
  const promoIntent = parsePromoIntent(userPrompt)
  if (promoIntent) {
    if (isSupabaseConfigured && supabase) {
      const { data } = await supabase.rpc('evaluar_promo', {
        p_query: promoIntent.query,
        p_list_price: promoIntent.listPrice,
        p_promo_type: promoIntent.promoType,
        p_direct_pct: promoIntent.directPct,
        p_bank_pct: promoIntent.bankPct,
      })
      if (data && typeof data === 'object' && !('error' in data)) {
        const ev = data as {
          effective_unit_price: number
          total_discount_pct: number
          market_min_price: number | null
          market_median_price: number | null
          cheapest_rival_store: string | null
          diff_vs_median_pct: number | null
          verdict: string
          min_units: number
        }
        const rivalText =
          ev.market_min_price && ev.cheapest_rival_store
            ? `El mínimo hoy en mercado es **${fmtARS(ev.market_min_price)}** en **${storeInfo(ev.cheapest_rival_store).name}** (mediana: **${fmtARS(ev.market_median_price)}**).`
            : 'No encontré suficientes referencias exactas para ese producto.'
        return {
          text: [
            `Veredicto para **${promoIntent.query}**: **${ev.verdict}**`,
            `• Precio efectivo real: **${fmtARS(ev.effective_unit_price)}** por unidad (${ev.total_discount_pct}% off real, llevando ${ev.min_units} u.).`,
            `• ${rivalText}`,
          ].join('\n'),
          rich: { items: [], suggestedCart: [], summaryBadge: ev.verdict },
        }
      }
    }

    const localPromoMap: Record<ParsedPromoIntent['promoType'], PromoType> = {
      direct: 'direct_pct',
      '2do_50': '2do_al_50',
      '2do_70': '2do_al_70',
      '2do_80': '2do_al_80',
      '2x1': '2do_al_50',
      '3x2': '3x2',
      '4x3': '4x3',
    }
    const localEv = evaluateArgentinePromo({
      productQuery: promoIntent.query,
      listPrice: promoIntent.listPrice,
      promoType: promoIntent.promoType === '2x1' ? 'direct_pct' : localPromoMap[promoIntent.promoType],
      directPct: promoIntent.promoType === '2x1' ? 50 : promoIntent.directPct,
      bankCashbackPct: promoIntent.bankPct,
      searchItems: localItems,
    })
    return {
      text: [
        `Veredicto para **${promoIntent.query}**: **${localEv.verdictLabel}**`,
        `• Precio efectivo real: **${fmtARS(localEv.effectiveUnitPrice)}** por unidad (${localEv.effectiveDiscountPct}% off real).`,
        localEv.marketMedian
          ? `• Mediana del mercado hoy (${dt}): **${fmtARS(localEv.marketMedian)}** · Mínimo: **${fmtARS(localEv.marketMin)}** en **${storeInfo(localEv.cheapestStore ?? '').name}**.`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
      rich: { items: [], suggestedCart: [], summaryBadge: localEv.verdictLabel },
    }
  }

  // 2. Detectar optimización de lista de compras (2+ ítems)
  const parsedList = parseListQuery(userPrompt)
  if (parsedList && parsedList.length >= 2) {
    if (localItems.length === 0) {
      return {
        text: 'Todavía estoy terminando de cargar el catálogo para optimizar la lista. Probá de nuevo en un segundo.',
        rich: { items: [], suggestedCart: [] },
      }
    }
    const opt = optimizeCartExact(parsedList, localItems)
    const lines: string[] = [
      `Armé la comparativa exacta de **${parsedList.length} productos** con precios del **${dt}**:`,
    ]
    if (opt.bestSingle) {
      lines.push(
        `• En 1 solo súper: **${storeInfo(opt.bestSingle.stores[0] ?? '').name}** → **${fmtARS(opt.bestSingle.totalCost)}** (${opt.bestSingle.itemsCovered}/${opt.bestSingle.totalItems} encontrados)`,
      )
    }
    if (opt.bestTwoStores && opt.bestTwoStores.stores.length === 2 && opt.savingsTwoVsSingle > 0) {
      const pair = opt.bestTwoStores.stores.map((s) => storeInfo(s).name).join(' + ')
      lines.push(
        `• Combinando 2 súpers (${pair}): **${fmtARS(opt.bestTwoStores.totalCost)}** — ahorrás **${fmtARS(opt.savingsTwoVsSingle)}**`,
      )
    }
    if (opt.bestSplit && opt.savingsSplitVsSingle > 0) {
      lines.push(
        `• Compra partida óptima: **${fmtARS(opt.bestSplit.totalCost)}** — máximo ahorro **${fmtARS(opt.savingsSplitVsSingle)}**`,
      )
    }

    const suggestedCart: CartEntry[] = []
    for (const ln of opt.lines) {
      if (ln.bestStore && ln.subtotal != null) {
        lines.push(
          `• ${ln.entry.qty}× **${ln.matchedName ?? ln.entry.query}** → ${storeInfo(ln.bestStore).name} (**${fmtARS(ln.subtotal)}**)`,
        )
        suggestedCart.push({
          id: ln.matchedId,
          query: ln.matchedName ?? ln.entry.query,
          qty: ln.entry.qty,
          cat: ln.matchedCat ?? undefined,
        })
      } else {
        lines.push(`• ${ln.entry.query} → sin coincidencia exacta hoy`)
      }
    }
    return {
      text: lines.join('\n'),
      rich: { items: [], suggestedCart, summaryBadge: `${parsedList.length} ítems optimizados` },
    }
  }

  // 3. Búsqueda inteligente de producto (NLU limpio + Supabase RPC con fotos y links!)
  const parsed = parseProductSearchIntent(userPrompt)
  let found: CatalogItem[] = []

  if (isSupabaseConfigured) {
    found = await searchProductsViaSupabase({
      query: parsed.cleanQuery,
      stores: parsed.storeFilter ? [parsed.storeFilter] : undefined,
      limit: 30,
    })
  }

  // Fallback offline al índice estático local si Supabase no devolvió resultados
  if (found.length === 0 && localItems.length > 0) {
    const localHits = searchCatalogItems(localItems, parsed.cleanQuery, {
      excludedKeywords: exclusions,
      limit: 30,
    })
      .filter((it) => !parsed.storeFilter || parsed.storeFilter in it.s)
      .map(searchIndexToCatalogItem)
    found = localHits
  }

  // Aplicar exclusiones del usuario y filtros de intención
  found = found.filter((item) => {
    if (parsed.onlyDeals && !(item.disc > 0 || item.hp)) return false
    if (exclusions.length > 0) {
      const hay = norm(`${item.name} ${item.brand}`)
      if (exclusions.some((kw) => hay.includes(kw))) return false
    }
    return true
  })

  // Ordenar según lo que pidió el usuario
  found.sort((a, b) => {
    if (parsed.sortBy === 'unit_asc') {
      return (a.up || a.min) - (b.up || b.min)
    }
    if (parsed.sortBy === 'discount_desc') {
      return b.disc - a.disc || a.min - b.min
    }
    if (parsed.sortBy === 'comparable') {
      return b.n - a.n || a.min - b.min
    }
    return a.min - b.min
  })

  if (found.length === 0) {
    return {
      text: `No encontré productos para **${parsed.cleanQuery}**${parsed.storeFilter ? ` en **${storeInfo(parsed.storeFilter).name}**` : ''} en el catálogo del ${dt}. Probá escribir solo el producto y la marca (ej: **yerba playadito**, **cafe molido** o **panales pampers**).`,
      rich: { items: [], suggestedCart: [] },
    }
  }

  const topItems = found.slice(0, 6)
  const winner = topItems[0]
  const winnerStore = storeInfo(winner.best).name
  const savings = winner.n >= 2 ? winner.max - winner.min : 0

  const introParts: string[] = []
  if (parsed.sortBy === 'unit_asc') {
    introParts.push(
      `La opción más conveniente por **${winner.u}** para **${parsed.cleanQuery}** es **${winner.name}** a **${fmtARS(winner.up)} ${winner.u}** (**${fmtARS(winner.min)}** en **${winnerStore}**).`,
    )
  } else {
    introParts.push(
      `El mejor precio hoy para **${parsed.cleanQuery}**${parsed.storeFilter ? ` en **${storeInfo(parsed.storeFilter).name}**` : ''} es **${winner.name}** a **${fmtARS(winner.min)}** en **${winnerStore}**${winner.up ? ` (${fmtARS(winner.up)} ${winner.u})` : ''}.`,
    )
  }

  if (savings >= 50) {
    introParts.push(
      `Comparado en **${winner.n} supermercados**, te ahorrás **${fmtARS(savings)}** frente al más caro (${fmtARS(winner.max)}).`,
    )
  }

  introParts.push(
    `Acá abajo te dejo las **${topItems.length} mejores opciones** con foto, link directo al súper y botón para sumar a tu changuito:`,
  )

  return {
    text: introParts.join('\n'),
    rich: {
      items: topItems,
      suggestedCart: topItems.slice(0, 3).map((it) => ({
        id: it.id,
        query: it.name,
        qty: 1,
        cat: it.cat,
      })),
      summaryBadge: `${found.length} encontrados · ${dt}`,
    },
  }
}

/**
 * Adapter 0: Motor Determinístico Híbrido (0 LLM, 0 cuota, consultas en vivo a Supabase RPC + fallback offline).
 */
export function createDeterministicConnectionAdapter(
  ctx: DeterministicContext,
): ConnectConnectionAdapter {
  return {
    async *connect(messages, _data, _abortSignal, runContext) {
      const now = Date.now()
      const messageId = `msg-${now}`
      const prompt = extractLastUserText(messages as Array<unknown>)
      const { text, rich } = await buildGroundedReply(prompt, ctx)

      ctx.onRichResults?.(messageId, rich)

      yield {
        type: 'RUN_STARTED',
        threadId: runContext.threadId,
        runId: runContext.runId,
        timestamp: now,
      } as never

      yield {
        type: 'TEXT_MESSAGE_START',
        messageId,
        role: 'assistant',
        timestamp: now,
      } as never

      const chunks = text.split('\n')
      for (let i = 0; i < chunks.length; i++) {
        const piece = i === chunks.length - 1 ? chunks[i] : `${chunks[i]}\n`
        yield {
          type: 'TEXT_MESSAGE_CONTENT',
          messageId,
          delta: piece,
          timestamp: Date.now(),
        } as never
      }

      yield {
        type: 'TEXT_MESSAGE_END',
        messageId,
        timestamp: Date.now(),
      } as never

      yield {
        type: 'RUN_FINISHED',
        threadId: runContext.threadId,
        runId: runContext.runId,
        finishReason: 'stop',
        timestamp: Date.now(),
      } as never
    },
  }
}

/**
 * Adapter 2: Conector Local Apple Silicon MLX (`mlx_lm.server` / Ollama OpenAI-compatible).
 */
export function createLocalMlxConnectionAdapter(params: {
  baseUrl: string
  model: string
  ctx: DeterministicContext
}): ConnectConnectionAdapter {
  return {
    async *connect(messages, _data, abortSignal, runContext) {
      const now = Date.now()
      const messageId = `mlx-${now}`
      const prompt = extractLastUserText(messages as Array<unknown>)
      const grounded = await buildGroundedReply(prompt, params.ctx)

      params.ctx.onRichResults?.(messageId, grounded.rich)

      yield {
        type: 'RUN_STARTED',
        threadId: runContext.threadId,
        runId: runContext.runId,
        timestamp: now,
      } as never

      yield {
        type: 'TEXT_MESSAGE_START',
        messageId,
        role: 'assistant',
        timestamp: now,
      } as never

      try {
        const cleanUrl = params.baseUrl.replace(/\/$/, '')
        const itemsSummary = grounded.rich.items
          .map(
            (it) =>
              `- ${it.name} (${it.brand || 'genérico'}): mejor ${fmtARS(it.min)} en ${storeInfo(it.best).name} (${fmtARS(it.up)} ${it.u}), en ${it.n} súpers (max ${fmtARS(it.max)})`,
          )
          .join('\n')

        const res = await fetch(`${cleanUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: abortSignal,
          body: JSON.stringify({
            model: params.model,
            stream: false,
            temperature: 0.2,
            messages: [
              {
                role: 'system',
                content:
                  'Sos Changui, asistente argentino de ChangoRadar. Respondé en 2 o 3 oraciones claras, amigables y en español rioplatense USANDO EXCLUSIVAMENTE los precios reales del CONTEXTO. No repitas toda la lista (las tarjetas de productos ya se muestran abajo). Nunca inventes precios.',
              },
              {
                role: 'user',
                content: `PREGUNTA:\n${prompt}\n\nDATOS REALES VERIFICADOS (${params.ctx.getLatestDt()}):\n${grounded.text}\n${itemsSummary}`,
              },
            ],
          }),
        })

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`)
        }
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>
        }
        const reply = json.choices?.[0]?.message?.content?.trim() || grounded.text

        yield {
          type: 'TEXT_MESSAGE_CONTENT',
          messageId,
          delta: reply,
          timestamp: Date.now(),
        } as never
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err)
        yield {
          type: 'TEXT_MESSAGE_CONTENT',
          messageId,
          delta:
            `No pude conectar con tu servidor MLX local en ${params.baseUrl} (${detail}). Te muestro el resultado verificado sin LLM:\n${grounded.text}`,
          timestamp: Date.now(),
        } as never
      }

      yield {
        type: 'TEXT_MESSAGE_END',
        messageId,
        timestamp: Date.now(),
      } as never

      yield {
        type: 'RUN_FINISHED',
        threadId: runContext.threadId,
        runId: runContext.runId,
        finishReason: 'stop',
        timestamp: Date.now(),
      } as never
    },
  }
}
