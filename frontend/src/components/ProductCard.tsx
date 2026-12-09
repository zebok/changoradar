import {
  RiAddLine,
  RiVipCrownFill,
  RiExternalLinkLine,
  RiHeartFill,
  RiHeartLine,
  RiSubtractLine,
} from '@remixicon/react'
import { Badge } from '@/components/tremor/Badge'
import { cx } from '@/components/tremor/utils'
import { fmtARS, norm, storeInfo } from '@/lib/format'
import { useAppState } from '@/lib/storage'
import type { CatalogItem, SearchIndexItem } from '@/types/catalog'

interface ProductCardProps {
  item: CatalogItem | SearchIndexItem
  trend?: { dir: 'subio' | 'bajo' | 'estable'; pct: number }
}

function isFullItem(item: CatalogItem | SearchIndexItem): item is CatalogItem {
  const first = Object.values(item.s)[0]
  return typeof first === 'object' && first !== null && 'p' in first
}

export function ProductCard({ item, trend }: ProductCardProps) {
  const { cart, addOrUpdateCart, isFavorite, toggleFavorite } = useAppState()
  const fav = isFavorite(item.id)
  const cartEntry = cart.find(
    (c) => c.id === item.id || norm(c.query) === norm(item.name),
  )
  const qty = cartEntry?.qty ?? 0

  const full = isFullItem(item)
  const imgUrl = full ? item.img : undefined

  const offers = Object.entries(item.s)
    .map(([storeKey, val]) => {
      if (typeof val === 'number') {
        return { storeKey, price: val, listPrice: undefined, disc: undefined, promoLabel: undefined, url: undefined }
      }
      return {
        storeKey,
        price: val.p,
        listPrice: val.lp,
        disc: val.d,
        promoLabel: val.pl,
        url: val.url,
      }
    })
    .sort((a, b) => a.price - b.price)

  const bestOffer = offers[0]
  const bestStore = storeInfo(item.best)

  return (
    <article className="group flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-all hover:border-teal-500/40 hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
      <div>
        {/* Header: imagen + título + fav */}
        <div className="flex items-start gap-3">
          <div className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/60">
            {imgUrl ? (
              <img
                src={imgUrl}
                alt={item.name}
                loading="lazy"
                className="h-full w-full object-contain p-1"
                onError={(e) => {
                  ;(e.currentTarget as HTMLImageElement).style.display = 'none'
                }}
              />
            ) : (
              <span className="text-2xl opacity-50">🛒</span>
            )}
            {item.disc >= 10 ? (
              <span className="absolute top-1 left-1 rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                -{Math.round(item.disc)}%
              </span>
            ) : null}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                {item.brand ? (
                  <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    {item.brand}
                  </p>
                ) : null}
                <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-slate-900 dark:text-slate-100">
                  {item.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => toggleFavorite(item)}
                aria-label={fav ? 'Quitar de favoritos' : 'Agregar a favoritos'}
                className={cx(
                  'shrink-0 rounded-lg p-1.5 transition-colors',
                  fav
                    ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400'
                    : 'text-slate-400 hover:bg-slate-100 hover:text-rose-500 dark:hover:bg-slate-800',
                )}
              >
                {fav ? <RiHeartFill className="h-4 w-4" /> : <RiHeartLine className="h-4 w-4" />}
              </button>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {item.n >= 2 ? (
                <Badge variant="default">{item.n} súpers</Badge>
              ) : (
                <Badge variant="neutral">1 súper</Badge>
              )}
              {item.sp >= 15 ? (
                <Badge variant="warning">Brecha {Math.round(item.sp)}%</Badge>
              ) : null}
              {trend && trend.dir !== 'estable' ? (
                <Badge variant={trend.dir === 'bajo' ? 'success' : 'error'}>
                  {trend.pct > 0 ? `+${trend.pct}%` : `${trend.pct}%`}
                </Badge>
              ) : null}
            </div>
          </div>
        </div>

        {/* Mejor precio destacado */}
        <div className="mt-3 flex items-baseline justify-between rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3 py-2 dark:border-emerald-900/60 dark:bg-emerald-950/40">
          <div>
            <div className="flex items-center gap-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              <RiVipCrownFill className="h-3.5 w-3.5 text-amber-500" />
              <span>Mejor: {bestStore.name}</span>
            </div>
            {item.up ? (
              <p className="text-[11px] tabular-nums text-emerald-700/80 dark:text-emerald-400/80">
                {fmtARS(item.up)} {item.u}
              </p>
            ) : null}
          </div>
          <div className="text-right">
            <span className="text-xl font-bold tabular-nums text-emerald-900 dark:text-emerald-200">
              {fmtARS(item.min)}
            </span>
            {bestOffer?.promoLabel ? (
              <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                {bestOffer.promoLabel}
              </p>
            ) : null}
          </div>
        </div>

        {/* Comparativa de todas las cadenas */}
        <div className="mt-2.5 space-y-1">
          {offers.map((offer, idx) => {
            const st = storeInfo(offer.storeKey)
            const isBest = idx === 0
            return (
              <div
                key={offer.storeKey}
                className={cx(
                  'flex items-center justify-between rounded-lg px-2 py-1 text-xs',
                  isBest
                    ? 'bg-slate-50 font-semibold dark:bg-slate-800/70'
                    : 'text-slate-600 dark:text-slate-400',
                )}
              >
                <span className="flex items-center gap-1.5">
                  <span className={cx('h-2 w-2 rounded-full', st.dot)} />
                  <span>{st.name}</span>
                  {offer.promoLabel ? (
                    <span className="rounded bg-amber-100 px-1 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      {offer.promoLabel}
                    </span>
                  ) : null}
                </span>
                <span className="flex items-center gap-1.5 tabular-nums">
                  {offer.listPrice && offer.listPrice > offer.price ? (
                    <span className="text-[10px] line-through opacity-60">
                      {fmtARS(offer.listPrice)}
                    </span>
                  ) : null}
                  <span className={isBest ? 'text-slate-900 dark:text-white' : ''}>
                    {fmtARS(offer.price)}
                  </span>
                  {offer.url ? (
                    <a
                      href={offer.url}
                      target="_blank"
                      rel="noreferrer"
                      title={`Ver en ${st.name}`}
                      className="text-slate-400 hover:text-teal-600 dark:hover:text-teal-400"
                    >
                      <RiExternalLinkLine className="h-3.5 w-3.5" />
                    </a>
                  ) : null}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* Footer: controles del changuito */}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        {qty > 0 ? (
          <div className="flex w-full items-center justify-between rounded-xl border border-teal-600/30 bg-teal-50/70 p-1 dark:border-teal-400/30 dark:bg-teal-950/40">
            <button
              type="button"
              onClick={() => addOrUpdateCart(item.name, -1, item.id, item.cat)}
              aria-label="Restar unidad"
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-teal-700 shadow-xs hover:bg-teal-100 dark:bg-slate-900 dark:text-teal-300"
            >
              <RiSubtractLine className="h-4 w-4" />
            </button>
            <span className="text-sm font-bold tabular-nums text-teal-900 dark:text-teal-200">
              {qty} en changuito
            </span>
            <button
              type="button"
              onClick={() => addOrUpdateCart(item.name, 1, item.id, item.cat)}
              aria-label="Sumar unidad"
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-600 text-white shadow-xs hover:bg-teal-700"
            >
              <RiAddLine className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => addOrUpdateCart(item.name, 1, item.id, item.cat)}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <RiAddLine className="h-4 w-4" />
            <span>Sumar al changuito</span>
          </button>
        )}
      </div>
    </article>
  )
}
