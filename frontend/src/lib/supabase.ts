import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim()
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim()

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'changoRadar_supabase_auth',
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null

/** Construye una URL absoluta respetando `BASE_URL` (GitHub Pages `/changoradar/` o localhost `/`). */
export function getAppUrl(subpath = ''): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://zebok.github.io'
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/')
  const cleanSub = subpath.replace(/^\//, '')
  return `${origin}${base}${cleanSub}`
}
