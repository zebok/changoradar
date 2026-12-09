import {
  RiCheckLine,
  RiCpuLine,
  RiMicLine,
  RiRobot2Line,
  RiSendPlane2Fill,
  RiShoppingCart2Line,
} from '@remixicon/react'
import { useChat } from '@tanstack/ai-react'
import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/tremor/Badge'
import { Card } from '@/components/tremor/Card'
import {
  createDeterministicConnectionAdapter,
  createLocalMlxConnectionAdapter,
} from '@/lib/ai/adapters'
import type { AiEngineMode } from '@/lib/ai/tools'
import { catalogIndexQueryOptions, searchIndexQueryOptions } from '@/lib/dataApi'
import { useAppState } from '@/lib/storage'
import type { CartEntry } from '@/types/catalog'

export const Route = createFileRoute('/asistente')({
  component: AssistantPage,
})

const QUICK_PROMPTS = [
  '¿Dónde está más barata la yerba Playadito 1kg?',
  'Armame un changuito con leche entera, aceite girasol, arroz y detergente',
  '¿Cuánto sale el papel higiénico más barato?',
  'Compará precio de café instantáneo',
]

function AssistantPage() {
  const { data: catalogIndex } = useQuery(catalogIndexQueryOptions())
  const { data: searchIndex, isLoading: loadingIndex } = useQuery(searchIndexQueryOptions(true))
  const { activeExclusionKeywords, addManyToCart, showToast } = useAppState()

  const [engine, setEngine] = useState<AiEngineMode>('deterministic')
  const [mlxUrl, setMlxUrl] = useState('http://localhost:8080/v1')
  const [mlxModel, setMlxModel] = useState('mlx-community/Qwen2.5-14B-Instruct-4bit')
  const [input, setInput] = useState('')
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
      onSuggestItems: (suggested: CartEntry[]) => setPendingSuggested(suggested),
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
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognition; webkitSpeechRecognition?: new () => SpeechRecognition })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognition }).webkitSpeechRecognition

    if (!SpeechRec) {
      showToast('Tu navegador no soporta dictado por voz')
      return
    }
    const rec = new SpeechRec()
    rec.lang = 'es-AR'
    rec.interimResults = false
    setListening(true)
    rec.onresult = (ev: SpeechRecognitionEvent) => {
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
                  Changui — Asistente Inteligente Híbrido
                </h1>
                <Badge variant="default">@tanstack/ai</Badge>
              </div>
              <p className="text-xs text-slate-500">
                Grounding estricto sobre {(searchIndex?.total_items ?? 0).toLocaleString('es-AR')} productos reales (snapshot {catalogIndex?.meta.latest_dt ?? '…'}). Nunca inventa un precio.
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
              <option value="deterministic">⚡ Motor Determinístico Offline ($0)</option>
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
      <Card className="flex min-h-[420px] flex-col justify-between p-4">
        <div className="flex-1 space-y-3 overflow-y-auto pb-4">
          {messages.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Preguntame por cualquier producto o pegame tu lista de compras:
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={loadingIndex}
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
            messages.map((msg) => {
              const isUser = msg.role === 'user'
              const text = msg.parts
                .filter((p) => p.type === 'text')
                .map((p) => p.content)
                .join('')
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      isUser
                        ? 'bg-teal-700 text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-100'
                    }`}
                  >
                    {text}
                  </div>
                </div>
              )
            })
          )}
        </div>

        {/* Confirmación humana (Human-in-the-Loop) antes de modificar el changuito */}
        {pendingSuggested.length > 0 ? (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-300 bg-teal-50/80 p-3 dark:border-teal-800 dark:bg-teal-950/40">
            <div className="flex items-center gap-2 text-xs font-semibold text-teal-900 dark:text-teal-200">
              <RiShoppingCart2Line className="h-4 w-4 shrink-0" />
              <span>
                ¿Querés sumar {pendingSuggested.length} ítem(s) sugeridos a Mi Changuito?
              </span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  addManyToCart(pendingSuggested)
                  showToast(`Sumados ${pendingSuggested.length} ítems a Mi Changuito`)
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
        <form onSubmit={handleSubmit} className="flex items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <button
            type="button"
            onClick={handleVoiceInput}
            title="Dictar por voz (es-AR)"
            className={`rounded-xl border p-2.5 transition ${
              listening
                ? 'border-rose-500 bg-rose-50 text-rose-600 animate-pulse'
                : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <RiMicLine className="h-5 w-5" />
          </button>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Preguntá o dictá: “¿dónde conviene comprar leche, yerba y aceite?”"
            className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
          <button
            type="submit"
            disabled={isLoading || loadingIndex || !input.trim()}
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

interface SpeechRecognitionEvent extends Event {
  results: {
    [index: number]: {
      [index: number]: {
        transcript: string
      }
    }
  }
}

interface SpeechRecognition extends EventTarget {
  lang: string
  interimResults: boolean
  start: () => void
  onresult: ((ev: SpeechRecognitionEvent) => void) | null
  onerror: ((ev: Event) => void) | null
  onend: (() => void) | null
}
