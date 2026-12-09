import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { Badge } from '@/components/tremor/Badge'
import { Card } from '@/components/tremor/Card'
import { CategoryBar } from '@/components/tremor/CategoryBar'
import { searchIndexQueryOptions } from '@/lib/dataApi'
import { fmtARS, fmtARSExact, storeInfo } from '@/lib/format'
import {
  type PromoEvaluationResult,
  type PromoType,
  evaluateArgentinePromo,
  searchCatalogItems,
} from '@/lib/optimizer'

export const Route = createFileRoute('/promos')({
  component: PromosPage,
})

function PromosPage() {
  const [subtab, setSubtab] = useState<'gondola' | 'barrio'>('gondola')
  const { data: searchIndex } = useQuery(searchIndexQueryOptions(true))

  // Promo gondola state
  const [product, setProduct] = useState('')
  const [listPrice, setListPrice] = useState('')
  const [promoType, setPromoType] = useState<PromoType>('2do_al_70')
  const [directPct, setDirectPct] = useState('20')
  const [bankPct, setBankPct] = useState('0')
  const [promoRes, setPromoRes] = useState<PromoEvaluationResult | null>(null)

  // Barrio state
  const [barrioProduct, setBarrioProduct] = useState('')
  const [barrioQty, setBarrioQty] = useState('1')
  const [barrioPaid, setBarrioPaid] = useState('')
  const [barrioSummary, setBarrioSummary] = useState<{
    unitPaid: number
    marketMin: number
    marketMedian: number
    cheapestStore: string
    diffPct: number
  } | null>(null)

  const handleEvalPromo = (e: React.FormEvent) => {
    e.preventDefault()
    const priceNum = Number(listPrice)
    if (!product.trim() || !priceNum || priceNum <= 0) return
    const res = evaluateArgentinePromo({
      productQuery: product,
      listPrice: priceNum,
      promoType,
      directPct: Number(directPct) || 0,
      bankCashbackPct: Number(bankPct) || 0,
      searchItems: searchIndex?.items ?? [],
    })
    setPromoRes(res)
  }

  const handleEvalBarrio = (e: React.FormEvent) => {
    e.preventDefault()
    const paid = Number(barrioPaid)
    const qty = Math.max(0.1, Number(barrioQty) || 1)
    if (!barrioProduct.trim() || !paid) return
    const unitPaid = Math.round((paid / qty) * 100) / 100
    const hits = searchCatalogItems(searchIndex?.items ?? [], barrioProduct, { limit: 40 })
    const prices: Array<{ store: string; p: number }> = []
    for (const h of hits) {
      for (const [st, p] of Object.entries(h.s)) prices.push({ store: st, p })
    }
    if (prices.length === 0) {
      setBarrioSummary(null)
      return
    }
    prices.sort((a, b) => a.p - b.p)
    const marketMin = prices[0].p
    const marketMedian = prices[Math.floor(prices.length / 2)].p
    const diffPct = Math.round(((unitPaid - marketMedian) / marketMedian) * 1000) / 10
    setBarrioSummary({
      unitPaid,
      marketMin,
      marketMedian,
      cheapestStore: prices[0].store,
      diffPct,
    })
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="inline-flex rounded-2xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setSubtab('gondola')}
          className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
            subtab === 'gondola'
              ? 'bg-teal-700 text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
          }`}
        >
          Promo en Góndola (Cazabobos)
        </button>
        <button
          type="button"
          onClick={() => setSubtab('barrio')}
          className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
            subtab === 'barrio'
              ? 'bg-teal-700 text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
          }`}
        >
          Comercio de Barrio
        </button>
      </div>

      {subtab === 'gondola' ? (
        <Card>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            ¿Es Promo real o Cazabobos?
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Calculá el precio efectivo real de promos argentinas (2do al 70%, 3x2, reintegros bancarios) y comparalo contra las 6 cadenas.
          </p>

          <form onSubmit={handleEvalPromo} className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Producto
              </span>
              <input
                value={product}
                onChange={(e) => setProduct(e.target.value)}
                placeholder="Ej: Yerba Playadito 1kg, Aceite Natura 1.5L, Pañales Pampers…"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                required
              />
            </label>

            <label>
              <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Precio de lista de 1 unidad ($)
              </span>
              <input
                type="number"
                step="0.01"
                min="1"
                value={listPrice}
                onChange={(e) => setListPrice(e.target.value)}
                placeholder="Ej: 5200"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800"
                required
              />
            </label>

            <label>
              <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Tipo de promoción
              </span>
              <select
                value={promoType}
                onChange={(e) => setPromoType(e.target.value as PromoType)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="2do_al_70">2do al 70% (35% off c/u)</option>
                <option value="2do_al_80">2do al 80% (40% off c/u)</option>
                <option value="2do_al_50">2do al 50% (25% off c/u)</option>
                <option value="3x2">3x2 (33,3% off c/u)</option>
                <option value="4x3">4x3 (25% off c/u)</option>
                <option value="direct_pct">% de descuento directo</option>
                <option value="none">Sin promo (precio regular)</option>
              </select>
            </label>

            {promoType === 'direct_pct' ? (
              <label>
                <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Descuento directo (%)
                </span>
                <input
                  type="number"
                  min="0"
                  max="90"
                  value={directPct}
                  onChange={(e) => setDirectPct(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800"
                />
              </label>
            ) : null}

            <label>
              <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Reintegro banco / billetera (%)
              </span>
              <input
                type="number"
                min="0"
                max="60"
                value={bankPct}
                onChange={(e) => setBankPct(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800"
              />
            </label>

            <div className="sm:col-span-2">
              <button
                type="submit"
                className="w-full rounded-xl bg-teal-700 py-3 text-sm font-bold text-white hover:bg-teal-800"
              >
                Evaluar oferta vs. mercado
              </button>
            </div>
          </form>

          {promoRes ? (
            <div className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge
                  variant={
                    promoRes.verdict === 'oportunidad'
                      ? 'success'
                      : promoRes.verdict === 'cazabobos'
                        ? 'error'
                        : 'warning'
                  }
                >
                  {promoRes.verdictLabel}
                </Badge>
                <span className="text-xs text-slate-500">
                  Descuento real efectivo: <strong>{promoRes.effectiveDiscountPct}%</strong>
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <p className="text-xs text-slate-500">Pagás por unidad</p>
                  <p className="text-xl font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {fmtARSExact(promoRes.effectiveUnitPrice)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Desembolso ({promoRes.unitsRequired} u.)</p>
                  <p className="text-xl font-bold tabular-nums text-slate-800 dark:text-slate-200">
                    {fmtARS(promoRes.totalOutlay)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">
                    Mínimo mercado ({promoRes.cheapestStore ? storeInfo(promoRes.cheapestStore).name : '—'})
                  </p>
                  <p className="text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {fmtARS(promoRes.marketMin)}
                  </p>
                </div>
              </div>

              {promoRes.marketMin != null && promoRes.marketMax != null && promoRes.marketMax > promoRes.marketMin ? (
                <CategoryBar
                  values={[35, 35, 30]}
                  colors={['emerald', 'amber', 'rose']}
                  marker={{
                    value: Math.max(
                      2,
                      Math.min(
                        98,
                        ((promoRes.effectiveUnitPrice - promoRes.marketMin) /
                          (promoRes.marketMax - promoRes.marketMin)) *
                          100,
                      ),
                    ),
                    tooltip: `Tu precio efectivo: ${fmtARS(promoRes.effectiveUnitPrice)}`,
                  }}
                />
              ) : null}

              <p className="text-sm text-slate-700 dark:text-slate-300">{promoRes.explanation}</p>
            </div>
          ) : null}
        </Card>
      ) : (
        <Card>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            Comercio de Barrio vs. Supermercados
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Compará lo que pagaste en la verdulería, carnicería o almacén contra los precios vigentes en las 6 cadenas.
          </p>

          <form onSubmit={handleEvalBarrio} className="mt-4 grid gap-4 sm:grid-cols-3">
            <label className="sm:col-span-3">
              <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Producto comprado
              </span>
              <input
                value={barrioProduct}
                onChange={(e) => setBarrioProduct(e.target.value)}
                placeholder="Ej: leche, yerba, aceite, queso cremoso…"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                required
              />
            </label>
            <label>
              <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Cantidad
              </span>
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={barrioQty}
                onChange={(e) => setBarrioQty(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800"
              />
            </label>
            <label className="sm:col-span-2">
              <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Total pagado ($)
              </span>
              <input
                type="number"
                min="1"
                value={barrioPaid}
                onChange={(e) => setBarrioPaid(e.target.value)}
                placeholder="Ej: 4500"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800"
                required
              />
            </label>
            <div className="sm:col-span-3">
              <button
                type="submit"
                className="w-full rounded-xl bg-teal-700 py-3 text-sm font-bold text-white hover:bg-teal-800"
              >
                Comparar contra supermercados
              </button>
            </div>
          </form>

          {barrioSummary ? (
            <div className="mt-5 grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-800/40">
              <div>
                <p className="text-xs text-slate-500">Pagaste c/u</p>
                <p className="text-xl font-extrabold tabular-nums">{fmtARS(barrioSummary.unitPaid)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Mediana en súper</p>
                <p className="text-xl font-bold tabular-nums">{fmtARS(barrioSummary.marketMedian)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">
                  Mínimo ({storeInfo(barrioSummary.cheapestStore).name})
                </p>
                <p className="text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {fmtARS(barrioSummary.marketMin)}
                </p>
              </div>
              <p className="text-sm sm:col-span-3">
                {barrioSummary.diffPct <= 0
                  ? `✅ ¡Bien comprado! Pagaste ${Math.abs(barrioSummary.diffPct)}% por debajo de la mediana de supermercados.`
                  : `⚠️ Pagaste ${barrioSummary.diffPct}% por encima de la mediana de supermercados.`}
              </p>
            </div>
          ) : null}
        </Card>
      )}
    </div>
  )
}
