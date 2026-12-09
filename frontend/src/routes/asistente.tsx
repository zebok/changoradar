import {
  RiAddLine,
  RiCheckLine,
  RiCpuLine,
  RiExternalLinkLine,
  RiMicLine,
  RiRobot2Line,
  RiSendPlane2Fill,
  RiShoppingCart2Line,
  RiVipCrownFill,
} from '@remixicon/react'
import { useChat } from '@tanstack/ai-react'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/tremor/Badge'
import { Card } from '@/components/tremor/Card'
import { cx } from '@/components/tremor/utils'
import {
  type ChanguiRichPayload,
  createDeterministicConnectionAdapter,
  createLocalMlxConnectionAdapter,
} from '@/lib/ai/adapters'
import type { AiEngineMode } from '@/lib/ai/tools'
import { catalogIndexQueryOptions, searchIndexQueryOptions } from '@/lib/dataApi'
import { fmtARS, storeInfo } from '@/lib/format'
import { useAppState } from '@/lib/storage'
import type { CartEntry, CatalogItem } from '@/types/catalog'

export const Route = createFileRoute('/asistente')({
  component: AssistantPage,
})

const QUICK_PROMPTS = [
  'Yerba Playadito más barata',
  '¿Cuál es el café molido más barato por kilo?',
  'Armame un changuito con 2 leche entera, aceite girasol, arroz y yerba playadito',
  '¿Conviene leche serenísima a $2500 con 2do al 70%?',
]

/** Renderiza negritas (**texto**) y viñetas sin mostrar asteriscos crudos. */
function FormattedReply({ text }: { text: string }) {
  const lines = text.split('\n').filter((l) => l.trim().length > 0)
  return (
    <div className="space-y-1.5">
      {lines.map((line, i) => {
        const isBullet = line.trim().startsWith('• ') || line.trim().startsWith('- ')
        const cleanLine = isBullet ? line.trim().slice(2) : line
        const parts = cleanLine.split(/(\*\*[^*]+\*\*)/g)
        const rendered = parts.map((part, idx) =>
          part.startsWith('**') && part.endsWith('**') ? (
            <strong key={idx} className="font-bold text-slate-900 dark:text-white">
              {part.slice(2, -2)}
            </strong>
          ) : (
            <span key={idx}>{part}</span>
          ),
        )
        return isBullet ? (
          <p key={i} className="flex items-start gap-2 pl-1">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600" />
            <span>{rendered}</span>
          </p>
        ) : (
          <p key={i}>{rendered}</p>
        )
      })}
    </div>
  )
}

/** Tarjeta compacta con foto, links a los supermercados y botón 1-tap "+ Sumar". */
function ChatProductCard({
  item,
  onAdd,
}: {
  item: CatalogItem
  onAdd: (item: CatalogItem) => void
}) {
  const offers = Object.entries(item.s)
    .map(([storeKey, val]) => ({ storeKey, ...val }))
    .sort((a, b) => a.p - b.p)
  const best = storeInfo(item.best)

  return (
    <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3 shadow-2xs transition hover:border-teal-500/50 dark:border-slate-700 dark:bg-slate-900">
      <div>
        <div className="flex items-start gap-2.5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-800">
            {item.img ? (
              <img
                src={item.img}
                alt={item.name}
                loading="lazy"
                className="h-full w-full object-contain p-0.5"
                onError={(e) => {
                  ;(e.currentTarget as HTMLImageElement).style.display = 'none'
                }}
              />
            ) : (
              <span className="text-lg opacity-50">🛒</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            {item.brand ? (
              <p className="truncate text-[10px] font-bold uppercase tracking-wide text-slate-400">
                {item.brand}
              </p>
            ) : null}
            <p className="line-clamp-2 text-xs font-semibold leading-snug text-slate-900 dark:text-slate-100">
              {item.name}
            </p>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-sm font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                {fmtARS(item.min)}
              </span>
              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-300">
                <RiVipCrownFill className="h-3 w-3 text-amber-500" />
                {best.name}
              </span>
            </div>
            {item.up ? (
              <p className="text-[10px] tabular-nums text-slate-500">
                {fmtARS(item.up)} {item.u}
              </p>
            ) : null}
          </div>
        </div>

        {/* Links directos por supermercado */}
        <div className="mt-2 flex flex-wrap gap-1">
          {offers.slice(0, 4).map((o, idx) => {
            const st = storeInfo(o.storeKey)
            const pill = (
              <span
                className={cx(
                  'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                  idx === 0
                    ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-900'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
                )}
              >
                <span className={cx('h-1.5 w-1.5 rounded-full', st.dot)} />
                {st.name} {fmtARS(o.p)}
                {o.url ? <RiExternalLinkLine className="h-2.5 w-2.5 opacity-70" /> : null}
              </span>
            )
            return o.url ? (
              <a
                key={o.storeKey}
                href={o.url}
                target="_blank"
                rel="noreferrer"
                title={`Abrir en ${st.name}`}
                className="hover:opacity-80"
              >
                {pill}
              </a>
            ) : (
              <span key={o.storeKey}>{pill}</span>
            )
          })}
        </div>
      </div>

      <button
        type="button"
        onClick={() => onAdd(item)}
        className="mt-2.5 flex w-full items-center justify-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800"
      >
        <RiAddLine className="h-3.5 w-3.5" />
        Sumar al changuito
      </button>
    </div>
  )
}

function AssistantPage() {
  const { data: catalogIndex } = useQuery(catalogIndexQueryOptions())
  const { data: searchIndex } = useQuery(searchIndexQueryOptions(true))
  const { activeExclusionKeywords, addOrUpdateCart, addManyToCart, showToast } = useAppState()

  const [engine, setEngine] = useState<AiEngineMode>('deterministic')
  const [mlxUrl, setMlxUrl] = useState('http://localhost:8080/v1')
  const [mlxModel, setMlxModel] = useState('mlx-community/Qwen2.5-14B-Instruct-4bit')
  const [input, setInput] = useState('')
  const [richByMsg, setRichByMsg] = useState<Record<string, ChanguiRichPayload>>({})
  const [richOrder, setRichOrder] = useState<ChanguiRichPayload[]>([])
  const [pendingSuggested, setPendingSuggested] = useState<CartEntry[]>([])
  const [listening, setListening] = useState(false)

  const itemsRef = useRef(searchIndex?.items ?? [])
  itemsRef.current = searchIndex?.items ?? []

  const latestDtRef = useRef(catalogIndex?.meta.latest_dt ?? 'hoy')
  latestDtRef.current = catalogIndex?.meta.latest_dt ?? 'hoy'

  const exclRef = useRef(activeExclusionKeywords)
  exclRef.current = activeExclusionKeywords

  const connection = useMemo(() => {
    const ctx = {
      getItems: () => itemsRef.current,
      getLatestDt: () => latestDtRef.current,
      getExclusions: () => exclRef.current,
      onRichResults: (messageId: string, payload: ChanguiRichPayload) => {
        setRichByMsg((prev) => ({ ...prev, [messageId]: payload }))
        setRichOrder((prev) => [...prev, payload])
        if (payload.items.length === 0 && payload.suggestedCart.length > 0) {
          setPendingSuggested(payload.suggestedCart)
        }
      },
    }

    if (engine === 'local_mlx') {
      return createLocalMlxConnectionAdapter({
        baseUrl: mlxUrl,
        model: mlxModel,
        ctx,
      })
    }
    return createDeterministicConnectionAdapter(ctx)
  }, [engine, mlxUrl, mlxModel])

  const { messages, sendMessage, isLoading, clear } = useChat({
    connection,
    threadId: `changui-${engine}`,
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const text = input.trim()
    if (!text || isLoading) return
    setPendingSuggested([])
    void sendMessage(text)
    setInput('')
  }

  const handleVoiceInput = () => {
    interface BrowserSpeechRec {
      lang: string
      interimResults: boolean
      onresult: ((ev: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null
      onerror: (() => void) | null
      onend: (() => void) | null
      start: () => void
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRec
      webkitSpeechRecognition?: new () => BrowserSpeechRec
    }
    const SpeechRec = win.SpeechRecognition ?? win.webkitSpeechRecognition

    if (!SpeechRec) {
      showToast('Tu navegador no soporta dictado por voz')
      return
    }
    const rec = new SpeechRec()
    rec.lang = 'es-AR'
    rec.interimResults = false
    setListening(true)
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript ?? ''
      if (transcript) setInput(transcript)
      setListening(false)
    }
    rec.onerror = () => setListening(false)
    rec.onend = () => setListening(false)
    rec.start()
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-teal-700 text-white">
              <RiRobot2Line className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-slate-900 dark:text-white">
                  Changui — Asistente Inteligente
                </h1>
                <Badge variant="default">Supabase FTS + @tanstack/ai</Badge>
              </div>
              <p className="text-xs text-slate-500">
                Consultá precios reales, compará por $/kg, auditá promos (2do al 70%, 3x2) o armá tu changuito. Nunca inventa precios.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={engine}
              onChange={(e) => setEngine(e.target.value as AiEngineMode)}
              aria-label="Motor de IA"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="deterministic">⚡ Búsqueda Inteligente + RPCs ($0)</option>
              <option value="local_mlx">🖥️ Mi Mac M5 Local (mlx_lm.server / Ollama)</option>
              <option value="cloud_gemini" disabled>
                ☁️ Gemini Nube Gratis (Fase 3 · Supabase Edge)
              </option>
            </select>
            {messages.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  clear()
                  setRichByMsg({})
                  setRichOrder([])
                  setPendingSuggested([])
                }}
                className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Limpiar chat
              </button>
            ) : null}
          </div>
        </div>

        {engine === 'local_mlx' ? (
          <div className="mt-3 grid gap-2 rounded-xl border border-violet-200 bg-violet-50/60 p-3 text-xs sm:grid-cols-2 dark:border-violet-900 dark:bg-violet-950/30">
            <div className="flex items-center gap-1.5 font-semibold text-violet-900 sm:col-span-2 dark:text-violet-200">
              <RiCpuLine className="h-4 w-4" />
              <span>Conexión local OpenAI-compatible (Apple Silicon MLX / Ollama)</span>
            </div>
            <input
              value={mlxUrl}
              onChange={(e) => setMlxUrl(e.target.value)}
              placeholder="http://localhost:8080/v1"
              className="rounded-lg border border-violet-200 bg-white px-2.5 py-1.5 dark:border-violet-800 dark:bg-slate-900"
            />
            <input
              value={mlxModel}
              onChange={(e) => setMlxModel(e.target.value)}
              placeholder="mlx-community/Qwen2.5-14B-Instruct-4bit"
              className="rounded-lg border border-violet-200 bg-white px-2.5 py-1.5 dark:border-violet-800 dark:bg-slate-900"
            />
          </div>
        ) : null}
      </Card>

      {/* Conversación */}
      <Card className="flex min-h-[440px] flex-col justify-between p-4">
        <div className="flex-1 space-y-4 overflow-y-auto pb-4">
          {messages.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Preguntame como hablás normalmente — entiendo marcas, promos y listas enteras:
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => {
                      setPendingSuggested([])
                      void sendMessage(prompt)
                    }}
                    className="rounded-full border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:border-teal-500 hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, msgIdx) => {
              const isUser = msg.role === 'user'
              const text = msg.parts
                .filter((p) => p.type === 'text')
                .map((p) => p.content)
                .join('')
              const assistantOrdinal = messages
                .slice(0, msgIdx)
                .filter((m) => m.role !== 'user').length
              const rich = !isUser
                ? (richByMsg[msg.id] ?? richOrder[assistantOrdinal])
                : undefined

              return (
                <div key={msg.id} className="space-y-2.5">
                  <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={cx(
                        'max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed',
                        isUser
                          ? 'bg-teal-700 text-white'
                          : 'border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-100',
                      )}
                    >
                      {isUser ? text : <FormattedReply text={text} />}
                    </div>
                  </div>

                  {/* Tarjetas ricas con foto + links a cada súper + botón "+ Sumar" */}
                  {rich && rich.items.length > 0 ? (
                    <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                      {rich.items.map((item) => (
                        <ChatProductCard
                          key={item.id}
                          item={item}
                          onAdd={(prod) => {
                            addOrUpdateCart(prod.name, 1, prod.id, prod.cat)
                            showToast(`Sumado "${prod.name}" al changuito`)
                          }}
                        />
                      ))}
                    </div>
                  ) : null}
                </div>
              )
            })
          )}
        </div>

        {/* Confirmación humana para listas completas */}
        {pendingSuggested.length > 0 ? (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-300 bg-teal-50/80 p-3 dark:border-teal-800 dark:bg-teal-950/40">
            <div className="flex items-center gap-2 text-xs font-semibold text-teal-900 dark:text-teal-200">
              <RiShoppingCart2Line className="h-4 w-4 shrink-0" />
              <span>
                ¿Querés sumar los {pendingSuggested.length} productos de esta lista a tu Changuito?
              </span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  addManyToCart(pendingSuggested)
                  showToast(`Sumados ${pendingSuggested.length} ítems al changuito`)
                  setPendingSuggested([])
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-800"
              >
                <RiCheckLine className="h-4 w-4" />
                Confirmar y agregar
              </button>
              <button
                type="button"
                onClick={() => setPendingSuggested([])}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-white dark:border-slate-700 dark:text-slate-300"
              >
                Descartar
              </button>
            </div>
          </div>
        ) : null}

        {/* Barra de entrada + voz */}
        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800"
        >
          <button
            type="button"
            onClick={handleVoiceInput}
            title="Dictar por voz (es-AR)"
            className={cx(
              'rounded-xl border p-2.5 transition',
              listening
                ? 'border-rose-500 bg-rose-50 text-rose-600 animate-pulse'
                : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800',
            )}
          >
            <RiMicLine className="h-5 w-5" />
          </button>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ej: “yerba playadito más barata” o “café molido por kilo”"
            className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
          <button
            type="submit"
            disabled={isLoading || !input.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <RiSendPlane2Fill className="h-4 w-4" />
            <span className="hidden sm:inline">Enviar</span>
          </button>
        </form>
      </Card>
    </div>
  )
}
