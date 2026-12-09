import * as Dialog from '@radix-ui/react-dialog'
import { RiCloseLine, RiDownloadLine, RiUploadLine } from '@remixicon/react'
import React, { useState } from 'react'
import { Badge } from '@/components/tremor/Badge'
import { ALL_STORE_KEYS, EXCLUSION_PRESETS, storeInfo } from '@/lib/format'
import { useAppState } from '@/lib/storage'
import type { FavoriteEntry } from '@/types/catalog'

interface FiltersDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  selectedStore: string
  onStoreChange: (store: string) => void
}

export function FiltersDrawer({
  open,
  onOpenChange,
  selectedStore,
  onStoreChange,
}: FiltersDrawerProps) {
  const {
    activeExclusionPresets,
    toggleExclusionPreset,
    customExclusions,
    addCustomExclusion,
    removeCustomExclusion,
    clearExclusions,
    favorites,
    importFavorites,
    showToast,
  } = useAppState()

  const [customInput, setCustomInput] = useState('')

  const handleExportFavs = () => {
    const blob = new Blob([JSON.stringify(favorites, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'changoradar-favoritos.json'
    a.click()
    URL.revokeObjectURL(url)
    showToast('Favoritos exportados')
  }

  const handleImportFavs = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const parsed = JSON.parse(await file.text()) as FavoriteEntry[]
      if (Array.isArray(parsed)) {
        importFavorites(parsed)
      }
    } catch {
      showToast('No se pudo leer el JSON de favoritos')
    }
    e.target.value = ''
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs" />
        <Dialog.Content className="fixed top-0 right-0 z-50 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <Dialog.Title className="text-base font-bold text-slate-900 dark:text-white">
              Filtros y Preferencias
            </Dialog.Title>
            <Dialog.Close className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
              <RiCloseLine className="h-5 w-5" />
            </Dialog.Close>
          </div>

          <div className="flex-1 space-y-6 overflow-y-auto p-5">
            {/* Supermercado */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                Filtrar por supermercado
              </label>
              <select
                value={selectedStore}
                onChange={(e) => onStoreChange(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="all">Todos los supermercados (6 cadenas)</option>
                {ALL_STORE_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {storeInfo(key).name}
                  </option>
                ))}
              </select>
            </div>

            {/* Exclusiones personales (solo cliente) */}
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Mis Exclusiones Personales
              </h4>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Ocultá rubros o palabras que vos no comprás. Solo se guarda en tu dispositivo y no afecta al resto.
              </p>

              <div className="mt-3 flex flex-wrap gap-2">
                {EXCLUSION_PRESETS.map((preset) => {
                  const active = activeExclusionPresets.includes(preset.id)
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => toggleExclusionPreset(preset.id)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'border-teal-600 bg-teal-600 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {preset.label}
                    </button>
                  )
                })}
              </div>

              <form
                className="mt-3 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  addCustomExclusion(customInput)
                  setCustomInput('')
                }}
              >
                <input
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  placeholder="Ej: gaseosa, chocolate…"
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  Ocultar
                </button>
              </form>

              {customExclusions.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {customExclusions.map((kw) => (
                    <Badge key={kw} variant="warning">
                      {kw}
                      <button
                        type="button"
                        onClick={() => removeCustomExclusion(kw)}
                        className="ml-1 font-bold hover:text-red-600"
                      >
                        ×
                      </button>
                    </Badge>
                  ))}
                </div>
              ) : null}

              {activeExclusionPresets.length > 0 || customExclusions.length > 0 ? (
                <button
                  type="button"
                  onClick={clearExclusions}
                  className="mt-3 text-xs font-medium text-rose-600 hover:underline dark:text-rose-400"
                >
                  Limpiar todas las exclusiones
                </button>
              ) : null}
            </div>

            {/* Compartir favoritos */}
            <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Respaldar Favoritos ({favorites.length})
              </h4>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Exportá o importá tu lista de favoritos en formato JSON como copia de seguridad.
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={handleExportFavs}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  <RiDownloadLine className="h-4 w-4" />
                  Exportar JSON
                </button>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
                  <RiUploadLine className="h-4 w-4" />
                  Importar JSON
                  <input type="file" accept="application/json" hidden onChange={handleImportFavs} />
                </label>
              </div>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
