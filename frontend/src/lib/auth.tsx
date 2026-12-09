import type { Session, User } from '@supabase/supabase-js'
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { getAppUrl, isSupabaseConfigured, supabase } from '@/lib/supabase'
import type { UserProfile } from '@/types/catalog'

interface AuthActionResult {
  ok: boolean
  message: string
}

interface AuthContextValue {
  configured: boolean
  loading: boolean
  session: Session | null
  user: User | null
  isAnonymous: boolean
  anonymousDisabled: boolean
  profile: UserProfile | null
  refreshProfile: () => Promise<UserProfile | null>
  updateProfile: (patch: Partial<Omit<UserProfile, 'user_id'>>) => Promise<boolean>
  ensureSession: () => Promise<User | null>
  sendMagicLink: (email: string) => Promise<AuthActionResult>
  signInWithGoogle: (mode?: 'auto' | 'signin') => Promise<AuthActionResult>
  signOut: () => Promise<void>
  deleteAccount: () => Promise<AuthActionResult>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [anonymousDisabled, setAnonymousDisabled] = useState<boolean>(false)

  const user = session?.user ?? null
  const isAnonymous = Boolean(user?.is_anonymous)

  const fetchProfile = useCallback(async (uid: string, authUser?: User | null): Promise<UserProfile | null> => {
    if (!supabase) return null
    const googleName = String(
      authUser?.user_metadata?.full_name || authUser?.user_metadata?.name || '',
    ).trim()

    const { data, error } = await supabase
      .from('profiles')
      .select(
        'user_id, display_name, avatar_emoji, simple_mode, preferred_stores, exclusion_presets, custom_exclusions, monthly_budget_ars, active_household_id',
      )
      .eq('user_id', uid)
      .maybeSingle()

    if (error) return null
    if (!data) {
      const { data: created } = await supabase
        .from('profiles')
        .upsert({ user_id: uid, display_name: googleName }, { onConflict: 'user_id' })
        .select(
          'user_id, display_name, avatar_emoji, simple_mode, preferred_stores, exclusion_presets, custom_exclusions, monthly_budget_ars, active_household_id',
        )
        .single()
      const cast = (created as UserProfile | null) ?? null
      setProfile(cast)
      return cast
    }
    const cast = data as UserProfile
    // Si vinculó Google y todavía no tenía nombre guardado, autocompletar desde Google
    if (!cast.display_name && googleName) {
      const { data: updated } = await supabase
        .from('profiles')
        .update({ display_name: googleName })
        .eq('user_id', uid)
        .select(
          'user_id, display_name, avatar_emoji, simple_mode, preferred_stores, exclusion_presets, custom_exclusions, monthly_budget_ars, active_household_id',
        )
        .single()
      if (updated) {
        const next = updated as UserProfile
        setProfile(next)
        return next
      }
    }
    setProfile(cast)
    return cast
  }, [])

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    if (!user?.id) return null
    return fetchProfile(user.id)
  }, [user?.id, fetchProfile])

  const ensureSession = useCallback(async (): Promise<User | null> => {
    if (!supabase) return null
    const { data } = await supabase.auth.getSession()
    if (data.session?.user) {
      setSession(data.session)
      return data.session.user
    }
    const { data: anonData, error: anonErr } = await supabase.auth.signInAnonymously()
    if (anonErr) {
      const code = (anonErr as { code?: string }).code ?? ''
      if (code === 'anonymous_provider_disabled' || anonErr.message.toLowerCase().includes('anonymous')) {
        setAnonymousDisabled(true)
      }
      return null
    }
    setSession(anonData.session)
    return anonData.user ?? null
  }, [])

  useEffect(() => {
    const sb = supabase
    if (!sb) {
      setLoading(false)
      return
    }
    let mounted = true

    const init = async () => {
      try {
        // Si volvió de linkIdentity con identity_already_exists (cuenta Google ya existente en otro dispositivo),
        // redirigir automáticamente a signInWithOAuth para entrar en esa cuenta existente.
        if (typeof window !== 'undefined') {
          const fullUrl = `${window.location.search}${window.location.hash}`
          if (fullUrl.includes('identity_already_exists')) {
            window.history.replaceState({}, '', window.location.pathname)
            await sb.auth.signInWithOAuth({
              provider: 'google',
              options: { redirectTo: getAppUrl('perfil') },
            })
            return
          }
        }

        const { data } = await sb.auth.getSession()
        if (!mounted) return

        if (data.session) {
          setSession(data.session)
          await fetchProfile(data.session.user.id, data.session.user)
        } else {
          // Acceso inmediato sin registro: intenta sesión anónima silenciosa
          const { data: anonData, error: anonErr } = await sb.auth.signInAnonymously()
          if (!mounted) return
          if (anonErr) {
            const msg = anonErr.message.toLowerCase()
            if (msg.includes('anonymous') || (anonErr as { code?: string }).code === 'anonymous_provider_disabled') {
              setAnonymousDisabled(true)
            }
          } else if (anonData.session) {
            setSession(anonData.session)
            await fetchProfile(anonData.session.user.id, anonData.session.user)
          }
        }
      } finally {
        if (mounted) setLoading(false)
      }
    }

    void init()

    const { data: sub } = sb.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return
      setSession(nextSession)
      if (nextSession?.user?.id) {
        void fetchProfile(nextSession.user.id, nextSession.user)
      } else {
        setProfile(null)
      }
    })

    return () => {
      mounted = false
      sub.subscription.unsubscribe()
    }
  }, [fetchProfile])

  const updateProfile = useCallback(
    async (patch: Partial<Omit<UserProfile, 'user_id'>>): Promise<boolean> => {
      if (!supabase || !user?.id) return false
      const { data, error } = await supabase
        .from('profiles')
        .upsert({ user_id: user.id, ...patch }, { onConflict: 'user_id' })
        .select(
          'user_id, display_name, avatar_emoji, simple_mode, preferred_stores, exclusion_presets, custom_exclusions, monthly_budget_ars, active_household_id',
        )
        .single()
      if (error || !data) return false
      setProfile(data as UserProfile)
      return true
    },
    [user?.id],
  )

  const sendMagicLink = useCallback(
    async (rawEmail: string): Promise<AuthActionResult> => {
      if (!supabase) {
        return { ok: false, message: 'Supabase no está configurado en este entorno.' }
      }
      const email = rawEmail.trim().toLowerCase()
      if (!email || !email.includes('@')) {
        return { ok: false, message: 'Ingresá un email válido.' }
      }
      const redirectTo = getAppUrl('perfil')

      // Si es usuario anónimo, vincula el email para conservar el mismo user.id y TODOS sus hogares/listas
      if (user?.is_anonymous) {
        const { error } = await supabase.auth.updateUser({ email }, { emailRedirectTo: redirectTo })
        if (!error) {
          return {
            ok: true,
            message:
              'Te enviamos un link de confirmación a tu correo. Al abrirlo tu cuenta queda guardada conservando todas tus listas y hogares.',
          }
        }
        // Si el correo ya existe en otra cuenta, enviar Magic Link de inicio de sesión normal
        if (!error.message.toLowerCase().includes('already')) {
          return { ok: false, message: error.message }
        }
      }

      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: redirectTo },
      })
      if (error) {
        return { ok: false, message: error.message }
      }
      return {
        ok: true,
        message: 'Te enviamos un Magic Link a tu email. Tocá el enlace desde tu celular o compu para entrar.',
      }
    },
    [user?.is_anonymous],
  )

  const signInWithGoogle = useCallback(
    async (mode: 'auto' | 'signin' = 'auto'): Promise<AuthActionResult> => {
      if (!supabase) {
        return { ok: false, message: 'Supabase no está configurado.' }
      }
      const redirectTo = getAppUrl('perfil')

      if (mode === 'auto' && user?.is_anonymous) {
        const { error } = await supabase.auth.linkIdentity({
          provider: 'google',
          options: { redirectTo },
        })
        if (!error) return { ok: true, message: 'Redirigiendo a Google…' }
        // Fallback a signInWithOAuth si esa cuenta de Google ya existía o manual linking falló
      }

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo },
      })
      if (error) {
        return {
          ok: false,
          message:
            error.message.toLowerCase().includes('provider') || error.message.toLowerCase().includes('disabled')
              ? 'Google OAuth todavía no está activado en el proyecto Supabase; podés entrar con Magic Link por email.'
              : error.message,
        }
      }
      return { ok: true, message: 'Redirigiendo a Google…' }
    },
    [user?.is_anonymous],
  )

  const signOut = useCallback(async () => {
    if (!supabase) return
    await supabase.auth.signOut()
    setSession(null)
    setProfile(null)
  }, [])

  const deleteAccount = useCallback(async (): Promise<AuthActionResult> => {
    if (!supabase || !user?.id) {
      return { ok: false, message: 'No hay una sesión activa para borrar.' }
    }
    const { error } = await supabase.rpc('delete_my_account')
    if (error) {
      return { ok: false, message: error.message }
    }
    try {
      const keys = Object.keys(localStorage).filter((k) => k.startsWith('changoRadar_'))
      for (const k of keys) localStorage.removeItem(k)
    } catch {
      // ignore
    }
    await supabase.auth.signOut()
    setSession(null)
    setProfile(null)
    return { ok: true, message: 'Tu cuenta y todos tus datos personales fueron eliminados definitivamente.' }
  }, [user?.id])

  const value = useMemo<AuthContextValue>(
    () => ({
      configured: isSupabaseConfigured,
      loading,
      session,
      user,
      isAnonymous,
      anonymousDisabled,
      profile,
      refreshProfile,
      updateProfile,
      ensureSession,
      sendMagicLink,
      signInWithGoogle,
      signOut,
      deleteAccount,
    }),
    [
      loading,
      session,
      user,
      isAnonymous,
      anonymousDisabled,
      profile,
      refreshProfile,
      updateProfile,
      ensureSession,
      sendMagicLink,
      signInWithGoogle,
      signOut,
      deleteAccount,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider')
  return ctx
}
