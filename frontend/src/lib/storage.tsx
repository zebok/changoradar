import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useAuth } from '@/lib/auth'
import { EXCLUSION_PRESETS, STARTER_CART, norm } from '@/lib/format'
import { getAppUrl, supabase } from '@/lib/supabase'
import type {
  CartEntry,
  CatalogItem,
  FavoriteEntry,
  HouseholdMemberRow,
  HouseholdSummary,
} from '@/types/catalog'

const LS = {
  theme: 'changoRadar_theme',
  simpleMode: 'changoRadar_simple_mode',
  cart: 'changoRadar_cart_v2',
  legacyCart: 'changoRadar_cart',
  favs: 'changoRadar_favorites',
  exclusionsPresets: 'changoRadar_excl_presets',
  exclusionsCustom: 'changoRadar_excl_custom',
  preferredStores: 'changoRadar_pref_stores',
}

const ALL_STORES = ['carrefour', 'coto', 'dia', 'disco', 'jumbo', 'vea']

function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function saveJSON(key: string, val: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(val))
  } catch {
    // ignore quota errors
  }
}

interface CloudListItemRow {
  id: string
  list_id: string
  product_key: string | null
  query: string
  cat: string | null
  qty: number
  checked: boolean
  assigned_to: string | null
  added_by: string | null
}

function mapCloudRow(row: CloudListItemRow): CartEntry {
  return {
    cloudId: row.id,
    id: row.product_key ?? null,
    query: row.query,
    qty: Math.max(1, Number(row.qty || 1)),
    cat: row.cat ?? undefined,
    checked: Boolean(row.checked),
    assignedTo: row.assigned_to ?? null,
    addedBy: row.added_by ?? null,
  }
}

export interface InviteLinkResult {
  ok: boolean
  message?: string
  token?: string
  url?: string
  whatsappUrl?: string
  householdName?: string
  expiresAt?: string
}

interface AppStateContextValue {
  theme: 'light' | 'dark'
  toggleTheme: () => void
  simpleMode: boolean
  toggleSimpleMode: () => void
  preferredStores: string[]
  togglePreferredStore: (storeKey: string) => void
  cart: CartEntry[]
  addOrUpdateCart: (query: string, delta: number, itemId?: string | null, cat?: string) => void
  addManyToCart: (entries: CartEntry[]) => void
  removeCartItem: (index: number) => void
  toggleCartItemChecked: (index: number) => void
  assignCartItem: (index: number, memberUserId: string | null) => void
  clearCart: () => void
  loadStarterCart: () => void
  loadFavsIntoCart: () => void
  cartTotalQty: number
  favorites: FavoriteEntry[]
  isFavorite: (id: string) => boolean
  toggleFavorite: (item: Pick<CatalogItem, 'id' | 'name' | 'brand' | 'cat'>) => void
  importFavorites: (items: FavoriteEntry[]) => void
  activeExclusionPresets: string[]
  toggleExclusionPreset: (presetId: string) => void
  customExclusions: string[]
  addCustomExclusion: (kw: string) => void
  removeCustomExclusion: (kw: string) => void
  clearExclusions: () => void
  activeExclusionKeywords: string[]
  // Fase 2: Hogares múltiples + Realtime
  households: HouseholdSummary[]
  householdsLoading: boolean
  activeHouseholdId: string | null
  activeHousehold: HouseholdSummary | null
  activeListId: string | null
  realtimeConnected: boolean
  switchHousehold: (householdId: string | null) => Promise<void>
  refreshHouseholds: () => Promise<void>
  createHousehold: (name: string, emoji?: string, nickname?: string) => Promise<{ ok: boolean; message: string }>
  createInviteLink: (householdId: string) => Promise<InviteLinkResult>
  acceptInviteToken: (token: string, nickname?: string) => Promise<{ ok: boolean; message: string; householdName?: string }>
  leaveHousehold: (householdId: string) => Promise<{ ok: boolean; message: string }>
  toastMessage: string | null
  showToast: (msg: string) => void
}

const AppStateContext = createContext<AppStateContextValue | null>(null)

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const { user, profile, updateProfile, ensureSession } = useAuth()

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem(LS.theme)
    return saved === 'dark' ? 'dark' : 'light'
  })

  const [simpleMode, setSimpleMode] = useState<boolean>(() => {
    return localStorage.getItem(LS.simpleMode) === 'true'
  })

  const [preferredStores, setPreferredStores] = useState<string[]>(() =>
    loadJSON<string[]>(LS.preferredStores, ALL_STORES),
  )

  const [cart, setCart] = useState<CartEntry[]>(() => {
    const v2 = loadJSON<CartEntry[] | null>(LS.cart, null)
    if (v2) return v2
    const legacy = loadJSON<Array<{ query?: string; qty?: number; id?: string | null }>>(LS.legacyCart, [])
    return legacy
      .filter((x) => x.query)
      .map((x) => ({ id: x.id ?? null, query: String(x.query), qty: Math.max(1, Number(x.qty ?? 1)) }))
  })

  const [favorites, setFavorites] = useState<FavoriteEntry[]>(() => loadJSON<FavoriteEntry[]>(LS.favs, []))
  const [activeExclusionPresets, setActiveExclusionPresets] = useState<string[]>(() =>
    loadJSON<string[]>(LS.exclusionsPresets, []),
  )
  const [customExclusions, setCustomExclusions] = useState<string[]>(() =>
    loadJSON<string[]>(LS.exclusionsCustom, []),
  )

  const [households, setHouseholds] = useState<HouseholdSummary[]>([])
  const [householdsLoading, setHouseholdsLoading] = useState<boolean>(false)
  const [personalListId, setPersonalListId] = useState<string | null>(null)
  const [activeHouseholdId, setActiveHouseholdId] = useState<string | null>(null)
  const [realtimeConnected, setRealtimeConnected] = useState<boolean>(false)
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  const cartRef = useRef(cart)
  cartRef.current = cart
  const favsRef = useRef(favorites)
  favsRef.current = favorites

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg)
  }, [])

  useEffect(() => {
    if (!toastMessage) return
    const timer = window.setTimeout(() => setToastMessage(null), 3000)
    return () => window.clearTimeout(timer)
  }, [toastMessage])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    localStorage.setItem(LS.theme, theme)
  }, [theme])

  useEffect(() => {
    document.documentElement.dataset.mode = simpleMode ? 'simple' : 'standard'
    localStorage.setItem(LS.simpleMode, String(simpleMode))
  }, [simpleMode])

  useEffect(() => {
    if (!activeHouseholdId) {
      saveJSON(LS.cart, cart)
    }
  }, [cart, activeHouseholdId])

  useEffect(() => {
    saveJSON(LS.favs, favorites)
  }, [favorites])

  useEffect(() => {
    saveJSON(LS.exclusionsPresets, activeExclusionPresets)
  }, [activeExclusionPresets])

  useEffect(() => {
    saveJSON(LS.exclusionsCustom, customExclusions)
  }, [customExclusions])

  useEffect(() => {
    saveJSON(LS.preferredStores, preferredStores)
  }, [preferredStores])

  // Sincronizar preferencias del perfil de Supabase cuando carga
  useEffect(() => {
    if (!profile) return
    setSimpleMode(Boolean(profile.simple_mode))
    if (Array.isArray(profile.preferred_stores) && profile.preferred_stores.length > 0) {
      setPreferredStores(profile.preferred_stores)
    }
    if (Array.isArray(profile.exclusion_presets)) {
      setActiveExclusionPresets(profile.exclusion_presets)
    }
    if (Array.isArray(profile.custom_exclusions)) {
      setCustomExclusions(profile.custom_exclusions)
    }
    setActiveHouseholdId(profile.active_household_id ?? null)
  }, [profile])

  const activeHousehold = useMemo(
    () => households.find((h) => h.id === activeHouseholdId) ?? null,
    [households, activeHouseholdId],
  )

  const activeListId = useMemo(() => {
    if (activeHousehold?.defaultListId) return activeHousehold.defaultListId
    return personalListId
  }, [activeHousehold, personalListId])

  const loadListItems = useCallback(async (listId: string) => {
    if (!supabase) return
    const { data, error } = await supabase
      .from('list_items')
      .select('id, list_id, product_key, query, cat, qty, checked, assigned_to, added_by')
      .eq('list_id', listId)
      .order('checked', { ascending: true })
      .order('created_at', { ascending: true })

    if (!error && data) {
      setCart((data as CloudListItemRow[]).map(mapCloudRow))
    }
  }, [])

  const refreshHouseholds = useCallback(async () => {
    if (!supabase || !user?.id) {
      setHouseholds([])
      setPersonalListId(null)
      return
    }
    setHouseholdsLoading(true)
    try {
      const { data: pListId } = await supabase.rpc('ensure_personal_list')
      const resolvedPersonalId = typeof pListId === 'string' ? pListId : null
      setPersonalListId(resolvedPersonalId)

      // Migración única de localStorage → lista personal en nube (conserva todo lo previo)
      const migFlag = `changoRadar_migrated_v2_${user.id}`
      if (resolvedPersonalId && !localStorage.getItem(migFlag)) {
        const { count } = await supabase
          .from('list_items')
          .select('id', { count: 'exact', head: true })
          .eq('list_id', resolvedPersonalId)

        const localItems = cartRef.current
        if ((count ?? 0) === 0 && localItems.length > 0) {
          await supabase.from('list_items').insert(
            localItems.map((it) => ({
              list_id: resolvedPersonalId,
              product_key: it.id,
              query: it.query,
              cat: it.cat ?? null,
              qty: Math.max(1, Math.min(99, it.qty)),
              checked: Boolean(it.checked),
              added_by: user.id,
            })),
          )
        }

        // Migrar favoritos locales a nube
        const localFavs = favsRef.current
        if (localFavs.length > 0) {
          await supabase.from('user_favorites').upsert(
            localFavs.map((f) => ({
              user_id: user.id,
              product_key: f.id,
              name: f.name,
              brand: f.brand ?? '',
              cat: f.cat ?? 'otros',
            })),
            { onConflict: 'user_id,product_key' },
          )
        }

        // Subir preferencias locales iniciales al perfil si el perfil estaba vacío
        await updateProfile({
          simple_mode: localStorage.getItem(LS.simpleMode) === 'true',
          exclusion_presets: loadJSON<string[]>(LS.exclusionsPresets, []),
          custom_exclusions: loadJSON<string[]>(LS.exclusionsCustom, []),
          preferred_stores: loadJSON<string[]>(LS.preferredStores, ALL_STORES),
        })

        localStorage.setItem(migFlag, new Date().toISOString())
      }

      // Cargar favoritos en nube
      const { data: cloudFavs } = await supabase
        .from('user_favorites')
        .select('product_key, name, brand, cat')
        .eq('user_id', user.id)
      if (cloudFavs && cloudFavs.length > 0) {
        setFavorites(
          cloudFavs.map((f) => ({
            id: f.product_key as string,
            name: f.name as string,
            brand: (f.brand as string) ?? '',
            cat: (f.cat as string) ?? 'otros',
          })),
        )
      }

      // Cargar Hogares + miembros + listas compartidas
      const { data: hhRows } = await supabase
        .from('households')
        .select('id, name, emoji, created_by')
        .order('created_at', { ascending: true })

      if (!hhRows || hhRows.length === 0) {
        setHouseholds([])
        return
      }

      const hhIds = hhRows.map((h) => h.id as string)
      const [{ data: memberRows }, { data: listRows }] = await Promise.all([
        supabase
          .from('household_members')
          .select('household_id, user_id, role, nickname, joined_at')
          .in('household_id', hhIds)
          .order('joined_at', { ascending: true }),
        supabase
          .from('shopping_lists')
          .select('id, household_id, is_default')
          .in('household_id', hhIds)
          .order('is_default', { ascending: false }),
      ])

      const membersByHh = new Map<string, HouseholdMemberRow[]>()
      for (const m of (memberRows ?? []) as HouseholdMemberRow[]) {
        const list = membersByHh.get(m.household_id) ?? []
        list.push(m)
        membersByHh.set(m.household_id, list)
      }

      const listByHh = new Map<string, string>()
      for (const l of (listRows ?? []) as Array<{ id: string; household_id: string }>) {
        if (!listByHh.has(l.household_id)) {
          listByHh.set(l.household_id, l.id)
        }
      }

      const summaries: HouseholdSummary[] = hhRows.map((h) => {
        const id = h.id as string
        const members = membersByHh.get(id) ?? []
        const me = members.find((m) => m.user_id === user.id)
        return {
          id,
          name: h.name as string,
          emoji: (h.emoji as string) || '🏠',
          created_by: h.created_by as string,
          defaultListId: listByHh.get(id) ?? null,
          myRole: me?.role ?? 'member',
          members,
        }
      })

      setHouseholds(summaries)
    } finally {
      setHouseholdsLoading(false)
    }
  }, [user?.id, updateProfile])

  // Inicializar hogares y nube cuando cambia el usuario
  useEffect(() => {
    if (!user?.id) {
      setHouseholds([])
      setPersonalListId(null)
      setActiveHouseholdId(null)
      setRealtimeConnected(false)
      return
    }
    void refreshHouseholds()
  }, [user?.id, refreshHouseholds])

  // Cargar ítems y suscribirse a Supabase Realtime para la lista activa
  useEffect(() => {
    const sb = supabase
    if (!sb || !activeListId || !user?.id) {
      setRealtimeConnected(false)
      return
    }

    void loadListItems(activeListId)

    const channel = sb
      .channel(`list-items-${activeListId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'list_items',
          filter: `list_id=eq.${activeListId}`,
        },
        () => {
          void loadListItems(activeListId)
        },
      )
      .subscribe((status) => {
        setRealtimeConnected(status === 'SUBSCRIBED')
      })

    return () => {
      setRealtimeConnected(false)
      void sb.removeChannel(channel)
    }
  }, [activeListId, user?.id, loadListItems])

  // Suscripción Realtime a miembros del hogar activo (avisa cuando alguien se une)
  useEffect(() => {
    const sb = supabase
    if (!sb || !activeHouseholdId || !user?.id) return
    const channel = sb
      .channel(`hh-members-${activeHouseholdId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'household_members',
          filter: `household_id=eq.${activeHouseholdId}`,
        },
        () => {
          void refreshHouseholds()
        },
      )
      .subscribe()

    return () => {
      void sb.removeChannel(channel)
    }
  }, [activeHouseholdId, user?.id, refreshHouseholds])

  const switchHousehold = useCallback(
    async (householdId: string | null) => {
      setActiveHouseholdId(householdId)
      if (user?.id) {
        await updateProfile({ active_household_id: householdId })
      }
      const target = households.find((h) => h.id === householdId)
      showToast(target ? `Cambiaste a ${target.emoji} ${target.name}` : 'Volviste a Mi Changuito Personal')
    },
    [user?.id, updateProfile, households, showToast],
  )

  const createHousehold = useCallback(
    async (name: string, emoji = '🏠', nickname = '') => {
      if (!supabase) return { ok: false, message: 'Supabase no configurado.' }
      const u = user ?? (await ensureSession())
      if (!u) {
        return {
          ok: false,
          message: 'Iniciá sesión desde Perfil (Magic Link) o activá el acceso sin cuenta en Supabase para crear un Hogar.',
        }
      }
      const { data, error } = await supabase.rpc('create_household_with_list', {
        p_name: name.trim(),
        p_emoji: emoji.trim() || '🏠',
        p_nickname: nickname.trim(),
      })
      if (error) return { ok: false, message: error.message }
      const hhId = (data as { household_id?: string } | null)?.household_id ?? null
      await refreshHouseholds()
      if (hhId) setActiveHouseholdId(hhId)
      showToast(`Hogar "${name.trim()}" creado y listo para compartir`)
      return { ok: true, message: 'Hogar creado' }
    },
    [user, ensureSession, refreshHouseholds, showToast],
  )

  const createInviteLink = useCallback(async (householdId: string): Promise<InviteLinkResult> => {
    if (!supabase) return { ok: false, message: 'Supabase no configurado.' }
    const { data, error } = await supabase.rpc('create_household_invite', {
      p_household_id: householdId,
      p_expires_hours: 168,
      p_max_uses: 10,
    })
    if (error || !data) {
      return { ok: false, message: error?.message ?? 'No se pudo generar la invitación.' }
    }
    const payload = data as { token: string; household_name: string; expires_at: string }
    const url = getAppUrl(`hogar?invite=${encodeURIComponent(payload.token)}`)
    const waText = `¡Sumate a nuestro Changuito compartido "${payload.household_name}" en ChangoRadar! Se sincroniza en tiempo real para comparar los 6 súper:\n${url}`
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(waText)}`
    return {
      ok: true,
      token: payload.token,
      url,
      whatsappUrl,
      householdName: payload.household_name,
      expiresAt: payload.expires_at,
    }
  }, [])

  const acceptInviteToken = useCallback(
    async (token: string, nickname = '') => {
      if (!supabase) return { ok: false, message: 'Supabase no configurado.' }
      const u = user ?? (await ensureSession())
      if (!u) {
        return {
          ok: false,
          message: 'Necesitás iniciar sesión (o activar acceso anónimo) para aceptar la invitación.',
        }
      }
      const { data, error } = await supabase.rpc('accept_household_invite', {
        p_token: token.trim(),
        p_nickname: nickname.trim(),
      })
      if (error || !data) {
        return { ok: false, message: error?.message ?? 'La invitación es inválida o venció.' }
      }
      const res = data as { household_id: string; household_name: string; already_member: boolean }
      await refreshHouseholds()
      setActiveHouseholdId(res.household_id)
      const msg = res.already_member
        ? `Ya formabas parte de "${res.household_name}"`
        : `¡Te sumaste al hogar "${res.household_name}"!`
      showToast(msg)
      return { ok: true, message: msg, householdName: res.household_name }
    },
    [user, ensureSession, refreshHouseholds, showToast],
  )

  const leaveHousehold = useCallback(
    async (householdId: string) => {
      if (!supabase) return { ok: false, message: 'Supabase no configurado.' }
      const { error } = await supabase.rpc('leave_household', { p_household_id: householdId })
      if (error) return { ok: false, message: error.message }
      if (activeHouseholdId === householdId) setActiveHouseholdId(null)
      await refreshHouseholds()
      showToast('Saliste del hogar')
      return { ok: true, message: 'Saliste del hogar' }
    },
    [activeHouseholdId, refreshHouseholds, showToast],
  )

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
  }, [])

  const toggleSimpleMode = useCallback(() => {
    setSimpleMode((prev) => {
      const next = !prev
      showToast(next ? 'Modo Simple activado (letra grande)' : 'Modo Estándar activado')
      if (user?.id) void updateProfile({ simple_mode: next })
      return next
    })
  }, [showToast, user?.id, updateProfile])

  const togglePreferredStore = useCallback(
    (storeKey: string) => {
      setPreferredStores((prev) => {
        const exists = prev.includes(storeKey)
        if (exists && prev.length === 1) return prev // mantener al menos 1 cadena
        const next = exists ? prev.filter((s) => s !== storeKey) : [...prev, storeKey]
        if (user?.id) void updateProfile({ preferred_stores: next })
        return next
      })
    },
    [user?.id, updateProfile],
  )

  const addOrUpdateCart = useCallback(
    (query: string, delta: number, itemId: string | null = null, cat?: string) => {
      const clean = query.trim()
      if (!clean) return

      const current = cartRef.current
      const idx = current.findIndex(
        (e) => (itemId && e.id === itemId) || norm(e.query) === norm(clean),
      )

      if (idx >= 0) {
        const existing = current[idx]
        const nextQty = existing.qty + delta
        if (nextQty <= 0) {
          setCart((prev) => prev.filter((_, i) => i !== idx))
          if (supabase && activeListId && existing.cloudId) {
            void supabase.from('list_items').delete().eq('id', existing.cloudId)
          }
          return
        }
        const bounded = Math.min(99, nextQty)
        setCart((prev) => prev.map((it, i) => (i === idx ? { ...it, qty: bounded } : it)))
        if (supabase && activeListId && existing.cloudId) {
          void supabase.from('list_items').update({ qty: bounded }).eq('id', existing.cloudId)
        }
        return
      }

      if (delta > 0) {
        const bounded = Math.min(99, delta)
        const tempEntry: CartEntry = {
          id: itemId,
          query: clean,
          qty: bounded,
          cat,
          checked: false,
          addedBy: user?.id ?? null,
        }
        setCart((prev) => [...prev, tempEntry])

        if (supabase && activeListId && user?.id) {
          void supabase
            .from('list_items')
            .insert({
              list_id: activeListId,
              product_key: itemId,
              query: clean,
              cat: cat ?? null,
              qty: bounded,
              checked: false,
              added_by: user.id,
            })
            .select('id, list_id, product_key, query, cat, qty, checked, assigned_to, added_by')
            .single()
            .then(({ data }) => {
              if (!data) return
              const mapped = mapCloudRow(data as CloudListItemRow)
              setCart((prev) =>
                prev.map((it) =>
                  !it.cloudId && norm(it.query) === norm(clean) ? mapped : it,
                ),
              )
            })
        }
      }
    },
    [activeListId, user?.id],
  )

  const addManyToCart = useCallback(
    (entries: CartEntry[]) => {
      for (const incoming of entries) {
        addOrUpdateCart(incoming.query, incoming.qty, incoming.id, incoming.cat)
      }
    },
    [addOrUpdateCart],
  )

  const removeCartItem = useCallback(
    (index: number) => {
      const target = cartRef.current[index]
      setCart((prev) => prev.filter((_, i) => i !== index))
      if (supabase && activeListId && target?.cloudId) {
        void supabase.from('list_items').delete().eq('id', target.cloudId)
      }
    },
    [activeListId],
  )

  const toggleCartItemChecked = useCallback(
    (index: number) => {
      const target = cartRef.current[index]
      if (!target) return
      const nextChecked = !target.checked
      setCart((prev) => prev.map((it, i) => (i === index ? { ...it, checked: nextChecked } : it)))
      if (supabase && activeListId && target.cloudId) {
        void supabase.from('list_items').update({ checked: nextChecked }).eq('id', target.cloudId)
      }
    },
    [activeListId],
  )

  const assignCartItem = useCallback(
    (index: number, memberUserId: string | null) => {
      const target = cartRef.current[index]
      if (!target) return
      setCart((prev) => prev.map((it, i) => (i === index ? { ...it, assignedTo: memberUserId } : it)))
      if (supabase && activeListId && target.cloudId) {
        void supabase.from('list_items').update({ assigned_to: memberUserId }).eq('id', target.cloudId)
      }
    },
    [activeListId],
  )

  const clearCart = useCallback(() => {
    setCart([])
    if (supabase && activeListId) {
      void supabase.from('list_items').delete().eq('list_id', activeListId)
    }
    showToast('Changuito vaciado')
  }, [activeListId, showToast])

  const loadStarterCart = useCallback(() => {
    const sb = supabase
    if (sb && activeListId && user?.id) {
      void sb
        .from('list_items')
        .delete()
        .eq('list_id', activeListId)
        .then(() =>
          sb.from('list_items').insert(
            STARTER_CART.map((it) => ({
              list_id: activeListId,
              product_key: it.id,
              query: it.query,
              cat: it.cat ?? null,
              qty: it.qty,
              checked: false,
              added_by: user.id,
            })),
          ),
        )
        .then(() => loadListItems(activeListId))
    }
    setCart(STARTER_CART)
    showToast('Canasta básica cargada (7 ítems)')
  }, [activeListId, user?.id, loadListItems, showToast])

  const loadFavsIntoCart = useCallback(() => {
    if (favorites.length === 0) {
      showToast('Todavía no marcaste productos favoritos')
      return
    }
    addManyToCart(favorites.map((f) => ({ id: f.id, query: f.name, qty: 1, cat: f.cat })))
    showToast(`Sumados ${favorites.length} favoritos al changuito`)
  }, [favorites, addManyToCart, showToast])

  const isFavorite = useCallback(
    (id: string) => favorites.some((f) => f.id === id),
    [favorites],
  )

  const toggleFavorite = useCallback(
    (item: Pick<CatalogItem, 'id' | 'name' | 'brand' | 'cat'>) => {
      const exists = favsRef.current.some((f) => f.id === item.id)
      if (exists) {
        setFavorites((prev) => prev.filter((f) => f.id !== item.id))
        showToast('Quitado de favoritos')
        if (supabase && user?.id) {
          void supabase
            .from('user_favorites')
            .delete()
            .eq('user_id', user.id)
            .eq('product_key', item.id)
        }
        return
      }
      setFavorites((prev) => [...prev, { id: item.id, name: item.name, brand: item.brand, cat: item.cat }])
      showToast('Guardado en favoritos')
      if (supabase && user?.id) {
        void supabase.from('user_favorites').upsert(
          {
            user_id: user.id,
            product_key: item.id,
            name: item.name,
            brand: item.brand ?? '',
            cat: item.cat ?? 'otros',
          },
          { onConflict: 'user_id,product_key' },
        )
      }
    },
    [showToast, user?.id],
  )

  const importFavorites = useCallback(
    (items: FavoriteEntry[]) => {
      setFavorites((prev) => {
        const map = new Map(prev.map((f) => [f.id, f]))
        for (const it of items) {
          if (it.id && it.name) map.set(it.id, it)
        }
        return Array.from(map.values())
      })
      if (supabase && user?.id && items.length > 0) {
        void supabase.from('user_favorites').upsert(
          items.map((f) => ({
            user_id: user.id,
            product_key: f.id,
            name: f.name,
            brand: f.brand ?? '',
            cat: f.cat ?? 'otros',
          })),
          { onConflict: 'user_id,product_key' },
        )
      }
      showToast(`Importados ${items.length} favoritos`)
    },
    [showToast, user?.id],
  )

  const toggleExclusionPreset = useCallback(
    (presetId: string) => {
      setActiveExclusionPresets((prev) => {
        const next = prev.includes(presetId) ? prev.filter((id) => id !== presetId) : [...prev, presetId]
        if (user?.id) void updateProfile({ exclusion_presets: next })
        return next
      })
    },
    [user?.id, updateProfile],
  )

  const addCustomExclusion = useCallback(
    (kw: string) => {
      const clean = norm(kw)
      if (!clean) return
      setCustomExclusions((prev) => {
        if (prev.includes(clean)) return prev
        const next = [...prev, clean]
        if (user?.id) void updateProfile({ custom_exclusions: next })
        return next
      })
    },
    [user?.id, updateProfile],
  )

  const removeCustomExclusion = useCallback(
    (kw: string) => {
      setCustomExclusions((prev) => {
        const next = prev.filter((x) => x !== kw)
        if (user?.id) void updateProfile({ custom_exclusions: next })
        return next
      })
    },
    [user?.id, updateProfile],
  )

  const clearExclusions = useCallback(() => {
    setActiveExclusionPresets([])
    setCustomExclusions([])
    if (user?.id) void updateProfile({ exclusion_presets: [], custom_exclusions: [] })
    showToast('Exclusiones limpiadas')
  }, [showToast, user?.id, updateProfile])

  const activeExclusionKeywords = useMemo(() => {
    const set = new Set<string>(customExclusions)
    for (const preset of EXCLUSION_PRESETS) {
      if (activeExclusionPresets.includes(preset.id)) {
        for (const kw of preset.keywords) set.add(kw)
      }
    }
    return Array.from(set)
  }, [activeExclusionPresets, customExclusions])

  const cartTotalQty = useMemo(() => cart.reduce((acc, item) => acc + item.qty, 0), [cart])

  const value = useMemo<AppStateContextValue>(
    () => ({
      theme,
      toggleTheme,
      simpleMode,
      toggleSimpleMode,
      preferredStores,
      togglePreferredStore,
      cart,
      addOrUpdateCart,
      addManyToCart,
      removeCartItem,
      toggleCartItemChecked,
      assignCartItem,
      clearCart,
      loadStarterCart,
      loadFavsIntoCart,
      cartTotalQty,
      favorites,
      isFavorite,
      toggleFavorite,
      importFavorites,
      activeExclusionPresets,
      toggleExclusionPreset,
      customExclusions,
      addCustomExclusion,
      removeCustomExclusion,
      clearExclusions,
      activeExclusionKeywords,
      households,
      householdsLoading,
      activeHouseholdId,
      activeHousehold,
      activeListId,
      realtimeConnected,
      switchHousehold,
      refreshHouseholds,
      createHousehold,
      createInviteLink,
      acceptInviteToken,
      leaveHousehold,
      toastMessage,
      showToast,
    }),
    [
      theme,
      toggleTheme,
      simpleMode,
      toggleSimpleMode,
      preferredStores,
      togglePreferredStore,
      cart,
      addOrUpdateCart,
      addManyToCart,
      removeCartItem,
      toggleCartItemChecked,
      assignCartItem,
      clearCart,
      loadStarterCart,
      loadFavsIntoCart,
      cartTotalQty,
      favorites,
      isFavorite,
      toggleFavorite,
      importFavorites,
      activeExclusionPresets,
      toggleExclusionPreset,
      customExclusions,
      addCustomExclusion,
      removeCustomExclusion,
      clearExclusions,
      activeExclusionKeywords,
      households,
      householdsLoading,
      activeHouseholdId,
      activeHousehold,
      activeListId,
      realtimeConnected,
      switchHousehold,
      refreshHouseholds,
      createHousehold,
      createInviteLink,
      acceptInviteToken,
      leaveHousehold,
      toastMessage,
      showToast,
    ],
  )

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>
}

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext)
  if (!ctx) throw new Error('useAppState debe usarse dentro de AppStateProvider')
  return ctx
}
