import type { CartEntry } from '@/types/catalog'

export interface StoreMeta {
  key: string
  name: string
  color: string
  badgeBg: string
  badgeText: string
  dot: string
}

export const STORE_META: Record<string, StoreMeta> = {
  carrefour: {
    key: 'carrefour',
    name: 'Carrefour',
    color: '#2563eb',
    badgeBg: 'bg-blue-50 dark:bg-blue-950/60',
    badgeText: 'text-blue-700 dark:text-blue-300',
    dot: 'bg-blue-600',
  },
  coto: {
    key: 'coto',
    name: 'Coto',
    color: '#dc2626',
    badgeBg: 'bg-red-50 dark:bg-red-950/60',
    badgeText: 'text-red-700 dark:text-red-300',
    dot: 'bg-red-600',
  },
  dia: {
    key: 'dia',
    name: 'Dia',
    color: '#e11d48',
    badgeBg: 'bg-rose-50 dark:bg-rose-950/60',
    badgeText: 'text-rose-700 dark:text-rose-300',
    dot: 'bg-rose-600',
  },
  jumbo: {
    key: 'jumbo',
    name: 'Jumbo',
    color: '#16a34a',
    badgeBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    badgeText: 'text-emerald-700 dark:text-emerald-300',
    dot: 'bg-emerald-600',
  },
  disco: {
    key: 'disco',
    name: 'Disco',
    color: '#ea580c',
    badgeBg: 'bg-orange-50 dark:bg-orange-950/60',
    badgeText: 'text-orange-700 dark:text-orange-300',
    dot: 'bg-orange-500',
  },
  vea: {
    key: 'vea',
    name: 'Vea',
    color: '#ca8a04',
    badgeBg: 'bg-amber-50 dark:bg-amber-950/60',
    badgeText: 'text-amber-800 dark:text-amber-300',
    dot: 'bg-amber-500',
  },
}

export const ALL_STORE_KEYS = ['carrefour', 'coto', 'dia', 'disco', 'jumbo', 'vea'] as const

export const CATEGORY_EMOJIS: Record<string, string> = {
  all: '✨',
  almacen: '🥫',
  lacteos: '🧀',
  desayuno: '🧉',
  bebidas: '🥤',
  carnes: '🥩',
  verduleria: '🥬',
  congelados: '🧊',
  limpieza: '🫧',
  perfumeria: '🧴',
  bebes: '🍼',
  mascotas: '🐾',
  hogar: '🏠',
  electro: '⚡',
  textil: '👕',
  tiempo_libre: '🚲',
  otros: '📦',
}

export const EXCLUSION_PRESETS: Array<{
  id: string
  label: string
  keywords: string[]
}> = [
  { id: 'alcohol', label: 'Sin alcohol', keywords: ['cerveza', 'vino', 'fernet', 'whisky', 'gin', 'vodka', 'aperitivo', 'sidra'] },
  { id: 'azucar', label: 'Sin azúcar / golosinas', keywords: ['azucar', 'caramelo', 'chupetin', 'gomitas', 'gaseosa'] },
  { id: 'carnes', label: 'Sin carnes', keywords: ['carne', 'pollo', 'cerdo', 'pescado', 'asado', 'milanesa', 'hamburguesa', 'fiambre', 'jamon', 'salame'] },
  { id: 'lacteos', label: 'Sin lácteos', keywords: ['leche', 'queso', 'yogur', 'manteca', 'crema de leche', 'dulce de leche'] },
  { id: 'bebes', label: 'Ocultar bebés/pañales', keywords: ['panal', 'pampers', 'huggies', 'babysec', 'mamadera'] },
  { id: 'mascotas', label: 'Ocultar mascotas', keywords: ['perro', 'gato', 'whiskas', 'pedigree', 'purina', 'piedras sanitarias'] },
]

export const STARTER_CART: CartEntry[] = [
  { id: null, query: 'yerba 1kg', qty: 1 },
  { id: null, query: 'leche entera 1l', qty: 4 },
  { id: null, query: 'aceite girasol 1.5', qty: 1 },
  { id: null, query: 'arroz 1kg', qty: 2 },
  { id: null, query: 'fideos 500g', qty: 3 },
  { id: null, query: 'papel higienico', qty: 1 },
  { id: null, query: 'detergente', qty: 1 },
]

export function norm(text: string | null | undefined): string {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function fmtARS(val: number | null | undefined): string {
  if (val == null || Number.isNaN(val)) return '—'
  return '$' + Math.round(val).toLocaleString('es-AR')
}

export function fmtARSExact(val: number | null | undefined): string {
  if (val == null || Number.isNaN(val)) return '—'
  return (
    '$' +
    Number(val).toLocaleString('es-AR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  )
}

export function storeInfo(key: string): StoreMeta {
  return (
    STORE_META[key] ?? {
      key,
      name: key.charAt(0).toUpperCase() + key.slice(1),
      color: '#64748b',
      badgeBg: 'bg-slate-100 dark:bg-slate-800',
      badgeText: 'text-slate-700 dark:text-slate-300',
      dot: 'bg-slate-500',
    }
  )
}
