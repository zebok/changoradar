-- ============================================================================
-- ChangoRadar — pgTAP Test Suite (RLS + SCD Type 2 Idempotency + 5 Public RPCs)
-- Ejecutar con: `supabase test db`
-- ============================================================================

BEGIN;

SELECT plan(12);

-- 1. Cargar snapshot día 1 vía private.merge_daily_snapshot
INSERT INTO private.stg_daily_prices (
    product_key, ean, canonical_group_id, er_match_method,
    name, brand, macro_category, unit_measure,
    store, store_product_id, price, list_price, verified_discount_pct,
    promo_label, unit_price_std, available, product_url, scraped_at
) VALUES
    ('ean:7790742352602', '7790742352602', 'ean:7790742352602', 'ean_exact',
     'Leche entera La Serenisima 1 L', 'La Serenisima', 'lacteos', '$/L',
     'carrefour', 'c1', 1500.00, 1800.00, 16.7, '15% OFF', 1500.00, true, 'https://example.com/c1', now()),
    ('ean:7790742352602', '7790742352602', 'ean:7790742352602', 'ean_exact',
     'Leche entera La Serenisima 1 L', 'La Serenisima', 'lacteos', '$/L',
     'coto', 'k1', 1650.00, NULL, NULL, NULL, 1650.00, true, 'https://example.com/k1', now()),
    ('ean:7790070411805', '7790070411805', 'ean:7790070411805', 'ean_exact',
     'Fideos Matarazzo Tallarin 500 g', 'Matarazzo', 'almacen', '$/kg',
     'coto', 'k2', 1100.00, NULL, NULL, NULL, 2200.00, true, 'https://example.com/k2', now());

SELECT private.merge_daily_snapshot('2026-12-08'::date, '{"er_match_rate_pct": 43.9}'::jsonb);

-- 2. Re-cargar día 2: precio de Carrefour NO cambia, precio de Coto SUBE de 1650 a 1750
INSERT INTO private.stg_daily_prices (
    product_key, ean, canonical_group_id, er_match_method,
    name, brand, macro_category, unit_measure,
    store, store_product_id, price, list_price, verified_discount_pct,
    promo_label, unit_price_std, available, product_url, scraped_at
) VALUES
    ('ean:7790742352602', '7790742352602', 'ean:7790742352602', 'ean_exact',
     'Leche entera La Serenisima 1 L', 'La Serenisima', 'lacteos', '$/L',
     'carrefour', 'c1', 1500.00, 1800.00, 16.7, '15% OFF', 1500.00, true, 'https://example.com/c1', now()),
    ('ean:7790742352602', '7790742352602', 'ean:7790742352602', 'ean_exact',
     'Leche entera La Serenisima 1 L', 'La Serenisima', 'lacteos', '$/L',
     'coto', 'k1', 1750.00, NULL, NULL, NULL, 1750.00, true, 'https://example.com/k1', now());

SELECT private.merge_daily_snapshot('2026-12-09'::date, '{"er_match_rate_pct": 44.1}'::jsonb);

-- Test 1: SCD2 no duplicó Carrefour (1 sola fila sin cambio)
SELECT is(
    (SELECT count(*)::int FROM catalog.price_history_scd2 WHERE product_key = 'ean:7790742352602' AND store = 'carrefour'),
    1,
    'SCD2 conserva 1 sola fila cuando el precio no cambia'
);

-- Test 2: SCD2 cerró intervalo anterior de Coto y abrió uno nuevo (2 filas)
SELECT is(
    (SELECT count(*)::int FROM catalog.price_history_scd2 WHERE product_key = 'ean:7790742352602' AND store = 'coto'),
    2,
    'SCD2 registra exactamente 2 versiones cuando cambia el precio en Coto'
);

-- Test 3: Versión cerrada tiene valid_to = 2026-12-08
SELECT is(
    (SELECT valid_to FROM catalog.price_history_scd2 WHERE product_key = 'ean:7790742352602' AND store = 'coto' AND valid_from = '2026-12-08'),
    '2026-12-08'::date,
    'SCD2 cierra intervalo anterior con valid_to = p_dt - 1'
);

-- Test 4: Verificar RLS activado en tablas clave
SELECT ok(
    (SELECT relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'catalog' AND c.relname = 'products'),
    'RLS habilitado en catalog.products'
);

SELECT ok(
    (SELECT relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'catalog' AND c.relname = 'store_prices_current'),
    'RLS habilitado en catalog.store_prices_current'
);

-- Test 5..12: Ejecutar como rol `anon` para verificar permisos RLS y las 5 RPCs públicas
SET LOCAL ROLE anon;

SELECT is(
    (SELECT count(*)::int FROM public.buscar_productos('leche serenisima', 'lacteos', NULL, NULL, 10)),
    1,
    'RPC buscar_productos encuentra leche serenisima como anon'
);

SELECT is(
    (SELECT store FROM public.comparar_producto('7790742352602') LIMIT 1),
    'carrefour',
    'RPC comparar_producto devuelve carrefour como opción más barata'
);

SELECT is(
    (SELECT count(*)::int FROM public.historial_precio('ean:7790742352602', 30)),
    3,
    'RPC historial_precio devuelve las 3 filas SCD2 (1 Carrefour + 2 Coto)'
);

SELECT is(
    (public.optimizar_lista(
        '[{"product_key":"ean:7790742352602","qty":2},{"product_key":"ean:7790070411805","qty":1}]'::jsonb,
        2,
        NULL
    )->'optimal_split'->>'total_ars')::numeric,
    4100.00,
    'RPC optimizar_lista calcula compra partida exacta ($1500*2 + $1100 = $4100)'
);

SELECT is(
    public.evaluar_promo('leche serenisima', 2000.00, '2do_70', 0, 0)->>'verdict',
    'EXCELENTE OPORTUNIDAD',
    'RPC evaluar_promo detecta excelente oportunidad ($1300 efectivo vs $1500 min)'
);

SELECT is(
    public.evaluar_promo('leche serenisima', 2500.00, 'direct', 10, 0)->>'verdict',
    'CAZABOBOS / CARA',
    'RPC evaluar_promo detecta cazabobos ($2250 efectivo vs mercado ~$1625)'
);

-- Test 12: anon NO puede escribir en catalog.products
SELECT throws_ok(
    $$INSERT INTO catalog.products (product_key, canonical_group_id, name) VALUES ('hack', 'hack', 'hack')$$,
    '42501',
    NULL,
    'anon tiene prohibido insertar en catalog.products'
);

SELECT * FROM finish();
ROLLBACK;
