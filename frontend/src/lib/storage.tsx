import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { EXCLUSION_PRESETS, STARTER_CART, norm } from '@/lib/format'
import type { CartEntry, CatalogItem, FavoriteEntry } from '@/types/catalog'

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

interface AppStateContextValue {
  theme: 'light' | 'dark'
  toggleTheme: () => void
  simpleMode: boolean
  toggleSimpleMode: () => void
  cart: CartEntry[]
  addOrUpdateCart: (query: string, delta: number, itemId?: string | null, cat?: string) => void
  addManyToCart: (entries: CartEntry[]) => void
  removeCartItem: (index: number) => void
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
  toastMessage: string | null
  showToast: (msg: string) => void
}

const AppStateContext = createContext<AppStateContextValue | null>(null)

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem(LS.theme)
    return saved === 'dark' ? 'dark' : 'light'
  })

  const [simpleMode, setSimpleMode] = useState<boolean>(() => {
    return localStorage.getItem(LS.simpleMode) === 'true'
  })

  const [cart, setCart] = useState<CartEntry[]>(() => {
    const v2 = loadJSON<CartEntry[] | null>(LS.cart, null)
    if (v2) return v2
    // Migrar carrito del frontend vanilla anterior si existía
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

  const [toastMessage, setToastMessage] = useState<string | null>(null)

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg)
  }, [])

  useEffect(() => {
    if (!toastMessage) return
    const timer = window.setTimeout(() => setToastMessage(null), 2800)
    return () => window.clearTimeout(timer)
  }, [toastMessage])

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', theme === 'dark')
    localStorage.setItem(LS.theme, theme)
  }, [theme])

  useEffect(() => {
    document.documentElement.dataset.mode = simpleMode ? 'simple' : 'standard'
    localStorage.setItem(LS.simpleMode, String(simpleMode))
  }, [simpleMode])

  useEffect(() => {
    saveJSON(LS.cart, cart)
  }, [cart])

  useEffect(() => {
    saveJSON(LS.favs, favorites)
  }, [favorites])

  useEffect(() => {
    saveJSON(LS.exclusionsPresets, activeExclusionPresets)
  }, [activeExclusionPresets])

  useEffect(() => {
    saveJSON(LS.exclusionsCustom, customExclusions)
  }, [customExclusions])

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
  }, [])

  const toggleSimpleMode = useCallback(() => {
    setSimpleMode((prev) => {
      const next = !prev
      showToast(next ? 'Modo Simple activado (letra grande)' : 'Modo Estándar activado')
      return next
    })
  }, [showToast])

  const addOrUpdateCart = useCallback(
    (query: string, delta: number, itemId: string | null = null, cat?: string) => {
      const clean = query.trim()
      if (!clean) return
      setCart((prev) => {
        const idx = prev.findIndex(
          (e) => (itemId && e.id === itemId) || norm(e.query) === norm(clean),
        )
        if (idx >= 0) {
          const nextQty = prev[idx].qty + delta
          if (nextQty <= 0) return prev.filter((_, i) => i !== idx)
          const copy = [...prev]
          copy[idx] = { ...copy[idx], qty: nextQty }
          return copy
        }
        if (delta > 0) {
          return [...prev, { id: itemId, query: clean, qty: delta, cat }]
        }
        return prev
      })
    },
    [],
  )

  const addManyToCart = useCallback((entries: CartEntry[]) => {
    setCart((prev) => {
      const next = [...prev]
      for (const incoming of entries) {
        const idx = next.findIndex(
          (e) => (incoming.id && e.id === incoming.id) || norm(e.query) === norm(incoming.query),
        )
        if (idx >= 0) {
          next[idx] = { ...next[idx], qty: next[idx].qty + incoming.qty }
        } else {
          next.push(incoming)
        }
      }
      return next
    })
  }, [])

  const removeCartItem = useCallback((index: number) => {
    setCart((prev) => prev.filter((_, i) => i !== index))
  }, [])

  const clearCart = useCallback(() => {
    setCart([])
    showToast('Changuito vaciado')
  }, [showToast])

  const loadStarterCart = useCallback(() => {
    setCart(STARTER_CART)
    showToast('Canasta básica cargada (7 ítems)')
  }, [showToast])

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
      setFavorites((prev) => {
        const exists = prev.some((f) => f.id === item.id)
        if (exists) {
          showToast('Quitado de favoritos')
          return prev.filter((f) => f.id !== item.id)
        }
        showToast('Guardado en favoritos')
        return [...prev, { id: item.id, name: item.name, brand: item.brand, cat: item.cat }]
      })
    },
    [showToast],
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
      showToast(`Importados ${items.length} favoritos`)
    },
    [showToast],
  )

  const toggleExclusionPreset = useCallback((presetId: string) => {
    setActiveExclusionPresets((prev) =>
      prev.includes(presetId) ? prev.filter((id) => id !== presetId) : [...prev, presetId],
    )
  }, [])

  const addCustomExclusion = useCallback((kw: string) => {
    const clean = norm(kw)
    if (!clean) return
    setCustomExclusions((prev) => (prev.includes(clean) ? prev : [...prev, clean]))
  }, [])

  const removeCustomExclusion = useCallback((kw: string) => {
    setCustomExclusions((prev) => prev.filter((x) => x !== kw))
  }, [])

  const clearExclusions = useCallback(() => {
    setActiveExclusionPresets([])
    setCustomExclusions([])
    showToast('Exclusiones limpiadas')
  }, [showToast])

  const activeExclusionKeywords = useMemo(() => {
    const set = new Set<string>(customExclusions)
    for (const preset of EXCLUSION_PRESETS) {
      if (activeExclusionPresets.includes(preset.id)) {
        for (const kw of preset.keywords) set.add(kw)
      }
    }
    return Array.from(set)
  }, [activeExclusionPresets, customExclusions])

  const cartTotalQty = useMemo(
    () => cart.reduce((acc, item) => acc + item.qty, 0),
    [cart],
  )

  const value = useMemo<AppStateContextValue>(
    () => ({
      theme,
      toggleTheme,
      simpleMode,
      toggleSimpleMode,
      cart,
      addOrUpdateCart,
      addManyToCart,
      removeCartItem,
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
      toastMessage,
      showToast,
    }),
    [
      theme,
      toggleTheme,
      simpleMode,
      toggleSimpleMode,
      cart,
      addOrUpdateCart,
      addManyToCart,
      removeCartItem,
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
