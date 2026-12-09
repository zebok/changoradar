import {
  RiBarChartGroupedLine,
  RiEqualizerLine,
  RiMoonLine,
  RiPriceTag3Line,
  RiRobot2Line,
  RiSearchLine,
  RiShoppingCart2Line,
  RiStore2Line,
  RiSunLine,
} from '@remixicon/react'
import { useQuery } from '@tanstack/react-query'
import { Link, Outlet, createRootRoute, useNavigate, useRouterState } from '@tanstack/react-router'
import { useState } from 'react'
import { FiltersDrawer } from '@/components/FiltersDrawer'
import { Badge } from '@/components/tremor/Badge'
import { cx } from '@/components/tremor/utils'
import { catalogIndexQueryOptions } from '@/lib/dataApi'
import { storeInfo } from '@/lib/format'
import { useAppState } from '@/lib/storage'

export const Route = createRootRoute({
  component: RootLayout,
})

function RootLayout() {
  const {
    theme,
    toggleTheme,
    simpleMode,
    toggleSimpleMode,
    cartTotalQty,
    activeExclusionKeywords,
    toastMessage,
  } = useAppState()

  const navigate = useNavigate()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const [quickSearch, setQuickSearch] = useState('')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [selectedStore, setSelectedStore] = useState('all')

  const { data: catalogIndex } = useQuery(catalogIndexQueryOptions())

  const freshnessEntries = Object.values(catalogIndex?.meta.stores_freshness ?? {})
  const freshCount = freshnessEntries.filter((f) => f.age_days === 0).length

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault()
    void navigate({
      to: '/',
      search: (prev) => ({
        ...prev,
        q: quickSearch.trim() || undefined,
        store: selectedStore !== 'all' ? selectedStore : undefined,
      }),
    })
  }

  const navItems = [
    { to: '/', label: 'Tienda', icon: RiStore2Line },
    { to: '/changuito', label: 'Mi Changuito', icon: RiShoppingCart2Line, badge: cartTotalQty },
    { to: '/promos', label: '¿Es Promo?', icon: RiPriceTag3Line },
    { to: '/asistente', label: 'Changui IA', icon: RiRobot2Line },
    { to: '/analytics', label: 'Analytics BI', icon: RiBarChartGroupedLine },
  ] as const

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Header Sticky */}
      <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3">
          <Link to="/" className="flex shrink-0 items-center gap-2.5">
            <img
              src={`${import.meta.env.BASE_URL}icon.svg`}
              alt="ChangoRadar"
              className="h-8 w-8 rounded-lg shadow-xs"
            />
            <div className="hidden sm:block">
              <span className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
                ChangoRadar
              </span>
              <span className="ml-1.5 rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                AR
              </span>
            </div>
          </Link>

          <form onSubmit={handleGlobalSearch} className="relative flex-1">
            <RiSearchLine className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={quickSearch}
              onChange={(e) => setQuickSearch(e.target.value)}
              placeholder="Buscar yerba, pañales, leche, aceite, alimento perro, electro o EAN…"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-4 pl-10 text-sm outline-none transition focus:border-teal-600 focus:bg-white focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-800 dark:focus:bg-slate-900"
            />
          </form>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={toggleSimpleMode}
              title="Cambiar entre Modo Estándar y Modo Simple (letra grande)"
              className={cx(
                'hidden items-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-semibold transition md:inline-flex',
                simpleMode
                  ? 'border-teal-600 bg-teal-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200',
              )}
            >
              {simpleMode ? 'Modo Simple: ON' : 'Modo Simple'}
            </button>

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="relative inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              title="Filtros y preferencias"
            >
              <RiEqualizerLine className="h-4 w-4" />
              <span className="hidden sm:inline">Filtros</span>
              {activeExclusionKeywords.length > 0 || selectedStore !== 'all' ? (
                <span className="h-2 w-2 rounded-full bg-teal-500" />
              ) : null}
            </button>

            <Link
              to="/changuito"
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-800 dark:bg-teal-600"
            >
              <RiShoppingCart2Line className="h-4 w-4" />
              <span className="hidden sm:inline">Changuito</span>
              {cartTotalQty > 0 ? (
                <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[11px] font-bold tabular-nums">
                  {cartTotalQty}
                </span>
              ) : null}
            </Link>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Cambiar tema claro u oscuro"
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <RiSunLine className="h-4 w-4" /> : <RiMoonLine className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Nav Bar + Frescura */}
        <div className="border-t border-slate-100 dark:border-slate-800/80">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4">
            <nav className="no-scrollbar flex items-center gap-1 overflow-x-auto py-1.5">
              {navItems.map((item) => {
                const Icon = item.icon
                const active =
                  item.to === '/'
                    ? pathname === '/' || pathname === import.meta.env.BASE_URL
                    : pathname.endsWith(item.to)
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={cx(
                      'inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors',
                      active
                        ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800',
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                    {'badge' in item && item.badge > 0 ? (
                      <span className="rounded-full bg-teal-600 px-1.5 text-[10px] font-bold text-white">
                        {item.badge}
                      </span>
                    ) : null}
                  </Link>
                )
              })}
            </nav>

            {catalogIndex ? (
              <div className="hidden items-center gap-2 lg:flex">
                <Badge variant={freshCount >= 5 ? 'success' : 'warning'}>
                  {catalogIndex.meta.latest_dt} · {catalogIndex.meta.total_items.toLocaleString('es-AR')} productos
                </Badge>
                <div className="flex items-center gap-1">
                  {freshnessEntries.map((st) => (
                    <span
                      key={st.store}
                      title={`${storeInfo(st.store).name}: ${st.products_count.toLocaleString('es-AR')} ítems (${st.last_dt})`}
                      className={cx(
                        'h-2.5 w-2.5 rounded-full',
                        st.age_days === 0 ? storeInfo(st.store).dot : 'bg-amber-400 ring-2 ring-amber-200',
                      )}
                    />
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5">
        <Outlet />
      </main>

      {/* Footer honesto */}
      <footer className="border-t border-slate-200 bg-white py-5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-2 px-4 sm:flex-row sm:items-center">
          <p>
            <strong>ChangoRadar</strong> · Precios online de referencia publicados en las webs oficiales de cada cadena (pueden variar por sucursal física o localidad).
          </p>
          <div className="flex items-center gap-3">
            <a
              href="https://huggingface.co/datasets/zebok8/changoradar"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-teal-700 hover:underline dark:text-teal-400"
            >
              Dataset Abierto (HF)
            </a>
            <span>·</span>
            <a
              href="https://github.com/zebok/changoradar"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-teal-700 hover:underline dark:text-teal-400"
            >
              GitHub
            </a>
          </div>
        </div>
      </footer>

      <FiltersDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        selectedStore={selectedStore}
        onStoreChange={(st) => {
          setSelectedStore(st)
          void navigate({
            to: '/',
            search: (prev) => ({
              ...prev,
              store: st !== 'all' ? st : undefined,
            }),
          })
        }}
      />

      {toastMessage ? (
        <div
          role="status"
          className="fixed right-4 bottom-4 z-50 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg dark:bg-teal-600"
        >
          {toastMessage}
        </div>
      ) : null}
    </div>
  )
}
