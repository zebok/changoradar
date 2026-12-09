import {
  RiAddLine,
  RiCheckLine,
  RiFileCopyLine,
  RiGroupLine,
  RiHome4Line,
  RiLogoutBoxRLine,
  RiShoppingCart2Line,
  RiUserAddLine,
  RiWhatsappLine,
} from '@remixicon/react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { zodValidator } from '@tanstack/zod-adapter'
import { useState } from 'react'
import { z } from 'zod'
import { Badge } from '@/components/tremor/Badge'
import { Card } from '@/components/tremor/Card'
import { cx } from '@/components/tremor/utils'
import { useAuth } from '@/lib/auth'
import { type InviteLinkResult, useAppState } from '@/lib/storage'

const hogarSearchSchema = z.object({
  invite: z.string().optional(),
})

export const Route = createFileRoute('/hogar')({
  validateSearch: zodValidator(hogarSearchSchema),
  component: HogarPage,
})

const EMOJI_CHOICES = ['🏠', '❤️', '🏡', '👨‍👩‍👧', '🥩', '🛒', '🎉', '🏖️']

function HogarPage() {
  const { invite } = Route.useSearch()
  const navigate = useNavigate()
  const { configured, user, isAnonymous, anonymousDisabled, profile } = useAuth()
  const {
    households,
    householdsLoading,
    activeHouseholdId,
    realtimeConnected,
    switchHousehold,
    createHousehold,
    createInviteLink,
    acceptInviteToken,
    leaveHousehold,
    showToast,
  } = useAppState()

  const [newName, setNewName] = useState('')
  const [newEmoji, setNewEmoji] = useState('❤️')
  const [myNickname, setMyNickname] = useState(profile?.display_name ?? '')
  const [creating, setCreating] = useState(false)
  const [accepting, setAccepting] = useState(false)
  const [inviteNickname, setInviteNickname] = useState(profile?.display_name ?? '')
  const [inviteResult, setInviteResult] = useState<Record<string, InviteLinkResult>>({})
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newName.trim()) return
    setCreating(true)
    setFeedback(null)
    const res = await createHousehold(newName, newEmoji, myNickname)
    setCreating(false)
    if (res.ok) {
      setNewName('')
      setFeedback({ type: 'ok', text: '¡Hogar creado! Ahora podés invitar a tu pareja o familia por WhatsApp.' })
    } else {
      setFeedback({ type: 'err', text: res.message })
    }
  }

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!invite) return
    setAccepting(true)
    setFeedback(null)
    const res = await acceptInviteToken(invite, inviteNickname)
    setAccepting(false)
    if (res.ok) {
      setFeedback({ type: 'ok', text: res.message })
      void navigate({ to: '/changuito' })
    } else {
      setFeedback({ type: 'err', text: res.message })
    }
  }

  const handleGenerateInvite = async (householdId: string) => {
    const res = await createInviteLink(householdId)
    if (!res.ok) {
      showToast(res.message ?? 'Error al crear invitación')
      return
    }
    setInviteResult((prev) => ({ ...prev, [householdId]: res }))
    showToast('Link de invitación generado (válido 7 días)')
  }

  const handleCopyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      showToast('Link copiado — pegalo en WhatsApp')
    } catch {
      showToast('No se pudo copiar el link')
    }
  }

  return (
    <div className="space-y-5">
      {/* Banner si llega desde un link de invitación de WhatsApp */}
      {invite ? (
        <Card className="border-2 border-teal-500 bg-teal-50/70 dark:border-teal-600 dark:bg-teal-950/30">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-teal-600 p-2.5 text-white">
              <RiUserAddLine className="h-5 w-5" />
            </div>
            <div className="flex-1 space-y-3">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  ¡Te invitaron a compartir un Changuito en tiempo real!
                </h2>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                  Al sumarte van a ver la misma lista en vivo desde sus celulares, tildar productos en el súper y optimizar dónde comprar más barato.
                </p>
              </div>
              <form onSubmit={handleAcceptInvite} className="flex flex-wrap items-center gap-2">
                <input
                  value={inviteNickname}
                  onChange={(e) => setInviteNickname(e.target.value)}
                  placeholder="Tu nombre o apodo (ej: Seba, Juli, Mamá…)"
                  className="min-w-[220px] flex-1 rounded-xl border border-teal-300 bg-white px-3.5 py-2 text-sm dark:border-teal-800 dark:bg-slate-900"
                />
                <button
                  type="submit"
                  disabled={accepting}
                  className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {accepting ? 'Sumándote…' : 'Unirme al Hogar'}
                </button>
              </form>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Cabecera */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
                Hogares Compartidos (Pareja & Familia)
              </h1>
              {realtimeConnected && activeHouseholdId ? (
                <Badge variant="success">En vivo</Badge>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Creá uno o varios hogares (por ejemplo <strong>Casa en pareja</strong>, <strong>Casa de Mamá y Papá</strong> o <strong>Asado con amigos</strong>). Cada hogar tiene su propia lista sincronizada al instante entre todos sus miembros.
            </p>
          </div>
          {activeHouseholdId ? (
            <button
              type="button"
              onClick={() => void switchHousehold(null)}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Volver a Mi Changuito Personal
            </button>
          ) : null}
        </div>

        {!configured ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
            Modo offline sin Supabase configurado: tu changuito se guarda localmente en este dispositivo.
          </div>
        ) : !user && anonymousDisabled ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
            Para crear o sumarte a un Hogar compartido, iniciá sesión con un Magic Link desde{' '}
            <button
              type="button"
              onClick={() => void navigate({ to: '/perfil' })}
              className="font-bold underline"
            >
              Mi Perfil
            </button>{' '}
            (o activá <em>Allow anonymous sign-ins</em> en Supabase Auth).
          </div>
        ) : isAnonymous ? (
          <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-xs text-teal-900 dark:border-teal-900 dark:bg-teal-950/30 dark:text-teal-200">
            Estás usando <strong>acceso rápido sin registro</strong>: ya podés crear y compartir Hogares ahora mismo. Cuando quieras guardarlos para abrirlos desde otro dispositivo, vinculá tu email en{' '}
            <button
              type="button"
              onClick={() => void navigate({ to: '/perfil' })}
              className="font-bold underline"
            >
              Mi Perfil
            </button>
            .
          </div>
        ) : null}

        {feedback ? (
          <div
            className={cx(
              'mt-3 rounded-xl px-3.5 py-2.5 text-xs font-medium',
              feedback.type === 'ok'
                ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300',
            )}
          >
            {feedback.text}
          </div>
        ) : null}
      </Card>

      {/* Lista de Hogares existentes */}
      <div className="grid gap-4 md:grid-cols-2">
        {/* Tarjeta Changuito Personal */}
        <Card
          className={cx(
            'transition',
            activeHouseholdId === null && 'ring-2 ring-teal-600 dark:ring-teal-500',
          )}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl">🛒</span>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Mi Changuito Personal
                </h2>
                <p className="text-xs text-slate-500">Solo visible para vos</p>
              </div>
            </div>
            {activeHouseholdId === null ? (
              <Badge variant="success">Activo</Badge>
            ) : (
              <button
                type="button"
                onClick={() => void switchHousehold(null)}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Usar este
              </button>
            )}
          </div>
          <div className="mt-4">
            <button
              type="button"
              onClick={() => {
                void switchHousehold(null)
                void navigate({ to: '/changuito' })
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-700"
            >
              <RiShoppingCart2Line className="h-3.5 w-3.5" />
              Abrir lista personal
            </button>
          </div>
        </Card>

        {householdsLoading ? (
          <Card>
            <p className="text-xs text-slate-500">Cargando tus hogares…</p>
          </Card>
        ) : (
          households.map((hh) => {
            const isActive = activeHouseholdId === hh.id
            const inviteData = inviteResult[hh.id]
            return (
              <Card
                key={hh.id}
                className={cx(
                  'space-y-3 transition',
                  isActive && 'ring-2 ring-teal-600 dark:ring-teal-500',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="text-2xl">{hh.emoji}</span>
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">{hh.name}</h2>
                      <p className="flex items-center gap-1 text-xs text-slate-500">
                        <RiGroupLine className="h-3.5 w-3.5" />
                        {hh.members.length} {hh.members.length === 1 ? 'miembro' : 'miembros'} ·{' '}
                        {hh.myRole === 'owner' ? 'Administrador' : 'Miembro'}
                      </p>
                    </div>
                  </div>
                  {isActive ? (
                    <Badge variant="success">Activo</Badge>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void switchHousehold(hh.id)}
                      className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      Activar
                    </button>
                  )}
                </div>

                {/* Chips de miembros */}
                <div className="flex flex-wrap gap-1.5">
                  {hh.members.map((m) => (
                    <span
                      key={m.user_id}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {m.nickname || (m.user_id === user?.id ? 'Vos' : 'Miembro')}
                      {m.role === 'owner' ? ' ★' : ''}
                    </span>
                  ))}
                </div>

                {/* Acciones */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      void switchHousehold(hh.id)
                      void navigate({ to: '/changuito' })
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    <RiShoppingCart2Line className="h-3.5 w-3.5" />
                    Abrir lista
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleGenerateInvite(hh.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <RiWhatsappLine className="h-3.5 w-3.5" />
                    Invitar
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`¿Seguro que querés salir de "${hh.name}"?`)) {
                        void leaveHousehold(hh.id)
                      }
                    }}
                    className="ml-auto inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                  >
                    <RiLogoutBoxRLine className="h-3.5 w-3.5" />
                    Salir
                  </button>
                </div>

                {/* Bloque de link de invitación recién generado */}
                {inviteData?.ok && inviteData.url ? (
                  <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900 dark:bg-emerald-950/30">
                    <p className="text-[11px] font-semibold text-emerald-900 dark:text-emerald-200">
                      Link de invitación listo (válido 7 días, hasta 10 personas):
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={inviteData.whatsappUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <RiWhatsappLine className="h-4 w-4" />
                        Enviar por WhatsApp
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopyLink(inviteData.url!)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-200"
                      >
                        <RiFileCopyLine className="h-3.5 w-3.5" />
                        Copiar link
                      </button>
                    </div>
                  </div>
                ) : null}
              </Card>
            )
          })
        )}
      </div>

      {/* Formulario crear nuevo Hogar */}
      <Card>
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <RiHome4Line className="h-4 w-4 text-teal-600" />
          Crear un nuevo Hogar compartido
        </h2>
        <form onSubmit={handleCreate} className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {EMOJI_CHOICES.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => setNewEmoji(em)}
                className={cx(
                  'flex h-10 w-10 items-center justify-center rounded-xl border text-lg transition',
                  newEmoji === em
                    ? 'border-teal-600 bg-teal-50 ring-2 ring-teal-500/30 dark:bg-teal-950/50'
                    : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800',
                )}
              >
                {em}
              </button>
            ))}
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nombre del hogar (ej: Casa con Juli, Mamá y Papá…)"
              maxLength={80}
              required
              className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              value={myNickname}
              onChange={(e) => setMyNickname(e.target.value)}
              placeholder="Tu nombre/apodo en este hogar (opcional)"
              maxLength={60}
              className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <button
            type="submit"
            disabled={creating || !configured}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {creating ? (
              'Creando…'
            ) : (
              <>
                <RiAddLine className="h-4 w-4" />
                Crear Hogar con lista compartida
              </>
            )}
          </button>
        </form>
      </Card>

      {/* Beneficios visuales */}
      <div className="grid gap-3 text-xs text-slate-600 dark:text-slate-400 sm:grid-cols-3">
        <Card className="space-y-1">
          <p className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
            <RiCheckLine className="h-4 w-4 text-teal-600" />
            En vivo en el súper
          </p>
          <p>Si tu pareja agrega «manteca» desde casa, te aparece al instante en el pasillo.</p>
        </Card>
        <Card className="space-y-1">
          <p className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
            <RiCheckLine className="h-4 w-4 text-teal-600" />
            Hogares independientes
          </p>
          <p>Podés tener tu lista personal, la de tu pareja y la de tus viejos sin mezclar nada.</p>
        </Card>
        <Card className="space-y-1">
          <p className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
            <RiCheckLine className="h-4 w-4 text-teal-600" />
            Privacidad con RLS
          </p>
          <p>Nadie fuera de tu Hogar puede leer ni editar tu lista (aislamiento en base de datos).</p>
        </Card>
      </div>
    </div>
  )
}
