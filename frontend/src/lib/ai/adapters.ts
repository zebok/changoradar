import type { ConnectConnectionAdapter } from '@tanstack/ai-react'
import { fmtARS, norm, storeInfo } from '@/lib/format'
import { optimizeCartExact, searchCatalogItems } from '@/lib/optimizer'
import type { CartEntry, SearchIndexItem } from '@/types/catalog'

export interface DeterministicContext {
  getItems: () => SearchIndexItem[]
  getLatestDt: () => string
  getExclusions: () => string[]
  onSuggestItems?: (items: CartEntry[]) => void
}

function extractLastUserText(messages: Array<unknown>): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as { role?: string; content?: string; parts?: Array<{ type?: string; content?: string }> }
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

function buildGroundedReply(userPrompt: string, ctx: DeterministicContext): {
  text: string
  suggested: CartEntry[]
} {
  const items = ctx.getItems()
  const dt = ctx.getLatestDt()
  const exclusions = ctx.getExclusions()

  if (items.length === 0) {
    return {
      text: 'Todavía estoy cargando el índice completo del catálogo. Probá de nuevo en un segundo.',
      suggested: [],
    }
  }

  // 1. Detectar si el usuario pidió optimizar una lista de varios ítems
  const parsedList = parseListQuery(userPrompt)
  if (parsedList && parsedList.length >= 2) {
    const opt = optimizeCartExact(parsedList, items)
    const lines: string[] = [
      `Analicé **${parsedList.length} productos** contra el catálogo real del **${dt}** (6 supermercados):`,
      '',
    ]
    if (opt.bestSingle) {
      lines.push(
        `• **Mejor compra en 1 solo súper:** ${storeInfo(opt.bestSingle.stores[0] ?? '').name} → **${fmtARS(opt.bestSingle.totalCost)}** (${opt.bestSingle.itemsCovered}/${opt.bestSingle.totalItems} encontrados).`,
      )
    }
    if (opt.bestTwoStores && opt.bestTwoStores.stores.length === 2 && opt.savingsTwoVsSingle > 0) {
      const pair = opt.bestTwoStores.stores.map((s) => storeInfo(s).name).join(' + ')
      lines.push(
        `• **En 2 súpers (${pair}):** **${fmtARS(opt.bestTwoStores.totalCost)}** (ahorrás **${fmtARS(opt.savingsTwoVsSingle)}** vs. 1 súper).`,
      )
    }
    if (opt.bestSplit && opt.savingsSplitVsSingle > 0) {
      lines.push(
        `• **Compra partida óptima:** **${fmtARS(opt.bestSplit.totalCost)}** (ahorrás **${fmtARS(opt.savingsSplitVsSingle)}**).`,
      )
    }
    lines.push('', '**Detalle verificado:**')
    const suggested: CartEntry[] = []
    for (const ln of opt.lines) {
      if (ln.bestStore && ln.subtotal != null) {
        lines.push(
          `- ${ln.entry.qty}× **${ln.matchedName ?? ln.entry.query}** → ${storeInfo(ln.bestStore).name} (**${fmtARS(ln.subtotal)}**)`,
        )
        suggested.push({
          id: ln.matchedId,
          query: ln.matchedName ?? ln.entry.query,
          qty: ln.entry.qty,
          cat: ln.matchedCat ?? undefined,
        })
      } else {
        lines.push(`- ${ln.entry.query} → *sin coincidencia exacta en el snapshot ${dt}*`)
      }
    }
    lines.push('', '_Precios online de referencia (pueden variar por sucursal física)._')
    return { text: lines.join('\n'), suggested }
  }

  // 2. Búsqueda puntual de producto / mejor precio / comparación
  const cleanSearch = userPrompt
    .replace(/¿|\?/g, '')
    .replace(
      /\b(donde|dónde|esta|está|mas|más|barato|barata|baratos|baratas|cuanto|cuánto|sale|cuesta|precio|precios|de|la|el|los|las|un|una|quiero|buscar|busca|buscame|comparar|compara|mejor|oferta|ofertas)\b/gi,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim()

  const queryToUse = cleanSearch.length >= 2 ? cleanSearch : userPrompt
  const hits = searchCatalogItems(items, queryToUse, {
    excludedKeywords: exclusions,
    limit: 6,
  }).sort((a, b) => a.min - b.min)

  if (hits.length === 0) {
    return {
      text: `No encontré productos con **"${queryToUse}"** en el snapshot del **${dt}**. Probá con menos palabras o el nombre de la marca (ej. *"yerba playadito"*, *"aceite natura"*, *"leche serenisima"*).`,
      suggested: [],
    }
  }

  const lines: string[] = [
    `Encontré **${hits.length} opciones reales** para **"${queryToUse}"** (snapshot **${dt}**):`,
    '',
  ]
  const suggested: CartEntry[] = []
  for (const item of hits) {
    const bestName = storeInfo(item.best).name
    const unitInfo = item.up ? ` · ${fmtARS(item.up)} ${item.u}` : ''
    const spreadInfo = item.n >= 2 ? ` · comparado en ${item.n} súpers (hasta ${fmtARS(item.max)})` : ''
    lines.push(`- **${item.name}** → **${fmtARS(item.min)}** en **${bestName}**${unitInfo}${spreadInfo}`)
    suggested.push({ id: item.id, query: item.name, qty: 1, cat: item.cat })
  }
  lines.push('', '_Podés confirmar abajo para sumar los ítems sugeridos a Mi Changuito._')
  return { text: lines.join('\n'), suggested: suggested.slice(0, 3) }
}

/**
 * Adapter 0: Motor Determinístico Offline (0 LLM, 0 cuota, 100% grounded en catálogo real).
 * Habla protocolo AG-UI nativo de `@tanstack/ai-react` (`useChat`).
 */
export function createDeterministicConnectionAdapter(
  ctx: DeterministicContext,
): ConnectConnectionAdapter {
  return {
    async *connect(messages, _data, _abortSignal, runContext) {
      const now = Date.now()
      const messageId = `msg-${now}`
      const prompt = extractLastUserText(messages as Array<unknown>)
      const { text, suggested } = buildGroundedReply(prompt, ctx)

      if (suggested.length > 0) {
        ctx.onSuggestItems?.(suggested)
      }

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

      // Stream por líneas para sensación ágil y responsiva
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
 * Inyecta contexto real del catálogo antes de consultar el modelo local para garantizar 0 alucinaciones.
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
      const grounded = buildGroundedReply(prompt, params.ctx)

      if (grounded.suggested.length > 0) {
        params.ctx.onSuggestItems?.(grounded.suggested)
      }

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
                  'Sos Changui, asistente argentino de ChangoRadar. Respondé breve, amigable y en español rioplatense USANDO EXCLUSIVAMENTE los precios y productos verificados en el CONTEXTO REAL. Nunca inventes un precio ni una tienda.',
              },
              {
                role: 'user',
                content: `PREGUNTA DEL USUARIO:\n${prompt}\n\nCONTEXTO REAL VERIFICADO (${params.ctx.getLatestDt()}):\n${grounded.text}`,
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
            `⚠️ No pude conectar con tu servidor MLX/Ollama en \`${params.baseUrl}\` (${detail}). ` +
            `Si estás en GitHub Pages HTTPS, necesitás un puente HTTPS local (Caddy) o abrir en \`http://localhost:5173\`. ` +
            `Mientras tanto, acá tenés la respuesta verificada sin LLM:\n\n${grounded.text}`,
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
