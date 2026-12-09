import {
  RiDeleteBin6Line,
  RiGoogleLine,
  RiLogoutBoxLine,
  RiMailSendLine,
  RiShieldCheckLine,
  RiUser3Line,
} from '@remixicon/react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/tremor/Badge'
import { Card } from '@/components/tremor/Card'
import { cx } from '@/components/tremor/utils'
import { useAuth } from '@/lib/auth'
import { EXCLUSION_PRESETS, STORE_META } from '@/lib/format'
import { useAppState } from '@/lib/storage'

export const Route = createFileRoute('/perfil')({
  component: PerfilPage,
})

const AVATARS = ['🛒', '🧉', '🥑', '🦊', '😎', '👩', '👨', '👵', '👴']

function PerfilPage() {
  const {
    configured,
    user,
    isAnonymous,
    anonymousDisabled,
    profile,
    updateProfile,
    sendMagicLink,
    signInWithGoogle,
    signOut,
    deleteAccount,
  } = useAuth()

  const {
    simpleMode,
    toggleSimpleMode,
    preferredStores,
    togglePreferredStore,
    activeExclusionPresets,
    toggleExclusionPreset,
    showToast,
  } = useAppState()

  const [email, setEmail] = useState('')
  const [authMsg, setAuthMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [sendingLink, setSendingLink] = useState(false)

  const [displayName, setDisplayName] = useState(profile?.display_name ?? '')
  const [avatarEmoji, setAvatarEmoji] = useState(profile?.avatar_emoji ?? '🛒')
  const [monthlyBudget, setMonthlyBudget] = useState(
    profile?.monthly_budget_ars ? String(profile.monthly_budget_ars) : '',
  )
  const [savingProfile, setSavingProfile] = useState(false)

  const [confirmDeleteText, setConfirmDeleteText] = useState('')
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    if (!profile) return
    setDisplayName(profile.display_name ?? '')
    setAvatarEmoji(profile.avatar_emoji || '🛒')
    setMonthlyBudget(profile.monthly_budget_ars ? String(profile.monthly_budget_ars) : '')
  }, [profile])

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault()
    setSendingLink(true)
    setAuthMsg(null)
    const res = await sendMagicLink(email)
    setSendingLink(false)
    setAuthMsg({ type: res.ok ? 'ok' : 'err', text: res.message })
    if (res.ok) setEmail('')
  }

  const handleGoogle = async () => {
    setAuthMsg(null)
    const res = await signInWithGoogle()
    if (!res.ok) setAuthMsg({ type: 'err', text: res.message })
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingProfile(true)
    const budgetNum = monthlyBudget.trim() ? Number(monthlyBudget) : null
    const ok = await updateProfile({
      display_name: displayName.trim(),
      avatar_emoji: avatarEmoji,
      monthly_budget_ars: budgetNum && budgetNum >= 0 ? budgetNum : null,
    })
    setSavingProfile(false)
    showToast(ok ? 'Perfil guardado en la nube' : 'Guardado localmente (iniciá sesión para sincronizar)')
  }

  const handleDeleteAccount = async () => {
    if (confirmDeleteText.trim().toUpperCase() !== 'BORRAR') return
    setDeleting(true)
    const res = await deleteAccount()
    setDeleting(false)
    setConfirmDeleteText('')
    setAuthMsg({ type: res.ok ? 'ok' : 'err', text: res.message })
    if (res.ok) showToast('Cuenta y datos eliminados')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Estado de cuenta + Acceso sin registro / Upgrade */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-2xl dark:bg-teal-950/60">
              {avatarEmoji}
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
                {displayName || 'Mi Perfil en ChangoRadar'}
              </h1>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                {!configured ? (
                  <Badge variant="neutral">Modo Offline Local</Badge>
                ) : user && !isAnonymous ? (
                  <>
                    <Badge variant="success">Cuenta sincronizada</Badge>
                    <span>{user.email ?? 'Cuenta vinculada'}</span>
                  </>
                ) : user && isAnonymous ? (
                  <Badge variant="warning">Acceso rápido sin cuenta (este dispositivo)</Badge>
                ) : (
                  <Badge variant="neutral">Sin sesión iniciada</Badge>
                )}
              </div>
            </div>
          </div>

          {user && !isAnonymous ? (
            <button
              type="button"
              onClick={() => {
                void signOut()
                showToast('Sesión cerrada')
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <RiLogoutBoxLine className="h-4 w-4" />
              Cerrar sesión
            </button>
          ) : null}
        </div>

        {/* Formulario Magic Link / Google si es anónimo o no inició sesión */}
        {configured && (!user || isAnonymous) ? (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50">
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {isAnonymous
                  ? 'Guardá tu cuenta para usar tus listas y Hogares desde cualquier celular'
                  : 'Iniciá sesión gratis sin contraseña (Magic Link)'}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {isAnonymous
                  ? 'Al vincular tu email o Google se conservan intactos tus favoritos, preferencias y todos tus Hogares compartidos.'
                  : anonymousDisabled
                    ? 'Te enviamos un enlace mágico a tu correo — un toque y entrás.'
                    : 'Entrá en 1 toque sin recordar contraseñas.'}
              </p>
            </div>

            <form onSubmit={handleMagicLink} className="flex flex-wrap gap-2">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu.email@ejemplo.com"
                className="min-w-[220px] flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
              <button
                type="submit"
                disabled={sendingLink}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <RiMailSendLine className="h-4 w-4" />
                {sendingLink ? 'Enviando…' : isAnonymous ? 'Vincular email' : 'Enviar Magic Link'}
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleGoogle()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <RiGoogleLine className="h-4 w-4" />
                {isAnonymous ? 'Vincular con Google' : 'Continuar con Google'}
              </button>
            </div>
          </div>
        ) : null}

        {authMsg ? (
          <div
            className={cx(
              'rounded-xl px-3.5 py-2.5 text-xs font-medium',
              authMsg.type === 'ok'
                ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300',
            )}
          >
            {authMsg.text}
          </div>
        ) : null}
      </Card>

      {/* Preferencias personales + Modo Simple */}
      <Card className="space-y-4">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <RiUser3Line className="h-4 w-4 text-teal-600" />
          Preferencias y Modo Simple
        </h2>

        {/* Modo Simple destacado (para mamá / papá) */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/50 p-3.5 dark:border-teal-900 dark:bg-teal-950/20">
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Modo Simple (ideal para mamá, papá o compras rápidas)
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Agranda la letra, los botones táctiles y muestra 3 accesos gigantes arriba: Buscar, Mi Lista y Dictar por voz.
            </p>
          </div>
          <button
            type="button"
            onClick={toggleSimpleMode}
            className={cx(
              'rounded-xl px-4 py-2 text-xs font-bold transition',
              simpleMode
                ? 'bg-teal-700 text-white hover:bg-teal-800'
                : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100',
            )}
          >
            {simpleMode ? 'Activado ✓' : 'Activar Modo Simple'}
          </button>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400">
              Elegí tu ícono
            </label>
            <div className="flex flex-wrap gap-1.5">
              {AVATARS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setAvatarEmoji(em)}
                  className={cx(
                    'flex h-10 w-10 items-center justify-center rounded-xl border text-lg',
                    avatarEmoji === em
                      ? 'border-teal-600 bg-teal-50 ring-2 ring-teal-500/30 dark:bg-teal-950/50'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800',
                  )}
                >
                  {em}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Tu nombre o apodo (visible en Hogares)
              </label>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={80}
                placeholder="Ej: Seba"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
                Presupuesto mensual objetivo (ARS, opcional)
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                value={monthlyBudget}
                onChange={(e) => setMonthlyBudget(e.target.value)}
                placeholder="Ej: 350000"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {savingProfile ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </form>

        {/* Supermercados preferidos */}
        <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
          <p className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-400">
            Supermercados habituales (se priorizan en tus búsquedas y optimizaciones)
          </p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(STORE_META).map(([key, meta]) => {
              const active = preferredStores.includes(key)
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => togglePreferredStore(key)}
                  className={cx(
                    'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition',
                    active
                      ? 'border-teal-600 bg-teal-50 text-teal-900 dark:border-teal-500 dark:bg-teal-950/40 dark:text-teal-200'
                      : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400',
                  )}
                >
                  <span className={cx('h-2 w-2 rounded-full', meta.dot)} />
                  {meta.name}
                </button>
              )
            })}
          </div>
        </div>

        {/* Exclusiones rápidas */}
        <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
          <p className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-400">
            Ocultar rubros o ingredientes que no comprás
          </p>
          <div className="flex flex-wrap gap-2">
            {EXCLUSION_PRESETS.map((preset) => {
              const active = activeExclusionPresets.includes(preset.id)
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => toggleExclusionPreset(preset.id)}
                  className={cx(
                    'rounded-xl border px-3 py-1.5 text-xs font-semibold transition',
                    active
                      ? 'border-rose-500 bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300',
                  )}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>
        </div>
      </Card>

      {/* Privacidad y Borrado de cuenta (Ley 25.326 Argentina) */}
      <Card className="space-y-3 border-rose-200/80 dark:border-rose-950">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <RiShieldCheckLine className="h-4 w-4 text-teal-600" />
          Privacidad y Control de Datos (Ley 25.326)
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          ChangoRadar no vende tus datos ni muestra publicidad invasiva. Podés revisar nuestra{' '}
          <Link to="/privacidad" className="font-semibold text-teal-700 underline dark:text-teal-400">
            Política de Privacidad
          </Link>{' '}
          y los{' '}
          <Link to="/terminos" className="font-semibold text-teal-700 underline dark:text-teal-400">
            Términos de Uso
          </Link>
          .
        </p>

        {user ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5 dark:border-rose-900/70 dark:bg-rose-950/20">
            <p className="text-xs font-bold text-rose-800 dark:text-rose-300">
              Borrar mi cuenta y todos mis datos
            </p>
            <p className="mt-0.5 text-[11px] text-rose-700 dark:text-rose-400">
              Elimina definitivamente tu perfil, favoritos, listas personales y te retira de tus hogares. Escribí <strong>BORRAR</strong> para confirmar:
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <input
                value={confirmDeleteText}
                onChange={(e) => setConfirmDeleteText(e.target.value)}
                placeholder="Escribí BORRAR"
                className="w-40 rounded-xl border border-rose-300 bg-white px-3 py-1.5 text-xs dark:border-rose-800 dark:bg-slate-900"
              />
              <button
                type="button"
                disabled={deleting || confirmDeleteText.trim().toUpperCase() !== 'BORRAR'}
                onClick={() => void handleDeleteAccount()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-40"
              >
                <RiDeleteBin6Line className="h-3.5 w-3.5" />
                {deleting ? 'Eliminando…' : 'Eliminar cuenta definitivamente'}
              </button>
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  )
}
