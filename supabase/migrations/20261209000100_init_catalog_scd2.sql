-- ============================================================================
-- ChangoRadar — Fase 1: Catalog Schema, SCD Type 2, FTS/Trigram & Strict RLS
-- Presupuesto objetivo: $0/mes (Supabase Free Tier 500 MB).
-- SCD Type 2 comprime 54+ días históricos en ~25-45 MB guardando solo cambios.
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE SCHEMA IF NOT EXISTS catalog;
CREATE SCHEMA IF NOT EXISTS metrics;
CREATE SCHEMA IF NOT EXISTS private;

-- Permisos base: `catalog` y `metrics` son de solo lectura pública; `private` nunca se expone.
GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA catalog TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA metrics TO anon, authenticated, service_role;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;

-- Wrapper IMMUTABLE de unaccent para columnas generadas e índices GIN
CREATE OR REPLACE FUNCTION catalog.immutable_unaccent(input_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
    SELECT extensions.unaccent('extensions.unaccent', coalesce(input_text, ''));
$$;

GRANT EXECUTE ON FUNCTION catalog.immutable_unaccent(text) TO anon, authenticated, service_role;

-- ────────────────────────────────────────────────────────────────────────────
-- 1. Catálogo canónico de productos (EAN estándar o entidad resuelta `er:*`)
-- ────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS catalog.products (
    product_key        text PRIMARY KEY,
    ean                text,
    canonical_group_id text NOT NULL,
    er_match_method    text NOT NULL DEFAULT 'ean_exact'
                       CHECK (er_match_method IN ('ean_exact', 'entity_resolved', 'single_sku')),
    name               text NOT NULL,
    brand              text NOT NULL DEFAULT '',
    macro_category     text NOT NULL DEFAULT 'otros',
    unit_measure       text NOT NULL DEFAULT '$/item',
    weight_kg          numeric(10, 4),
    volume_liters      numeric(10, 4),
    pack_units         integer,
    image_url          text,
    search_text        text GENERATED ALWAYS AS (
                           lower(catalog.immutable_unaccent(
                               coalesce(name, '') || ' ' || coalesce(brand, '') || ' ' || coalesce(ean, '')
                           ))
                       ) STORED,
    search_vector      tsvector GENERATED ALWAYS AS (
                           to_tsvector(
                               'spanish',
                               catalog.immutable_unaccent(coalesce(name, '') || ' ' || coalesce(brand, ''))
                           )
                       ) STORED,
    first_seen_dt      date NOT NULL DEFAULT CURRENT_DATE,
    last_seen_dt       date NOT NULL DEFAULT CURRENT_DATE,
    updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_search_vector
    ON catalog.products USING GIN (search_vector);

CREATE INDEX IF NOT EXISTS idx_products_search_trgm
    ON catalog.products USING GIN (search_text extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_products_macro_category
    ON catalog.products (macro_category);

CREATE INDEX IF NOT EXISTS idx_products_ean
    ON catalog.products (ean)
    WHERE ean IS NOT NULL;

-- ────────────────────────────────────────────────────────────────────────────
-- 2. Precios vigentes por cadena (snapshot actual + columna `region`/`province` reservada)
-- ────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS catalog.store_prices_current (
    product_key           text NOT NULL REFERENCES catalog.products(product_key) ON DELETE CASCADE,
    store                 text NOT NULL
                          CHECK (store IN ('carrefour', 'coto', 'dia', 'disco', 'jumbo', 'vea')),
    region                text NOT NULL DEFAULT 'AR-WEB',
    province              text, -- Reservado para futura expansión federal (oculto en UI)
    store_product_id      text NOT NULL,
    price                 numeric(12, 2) NOT NULL CHECK (price >= 50 AND price <= 10000000),
    list_price            numeric(12, 2),
    verified_discount_pct numeric(5, 2),
    promo_label           text,
    unit_price_std        numeric(12, 2),
    unit_measure          text NOT NULL DEFAULT '$/item',
    available             boolean NOT NULL DEFAULT true,
    product_url           text,
    dt                    date NOT NULL,
    scraped_at            timestamptz,
    updated_at            timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (product_key, store)
);

CREATE INDEX IF NOT EXISTS idx_store_prices_store_price
    ON catalog.store_prices_current (store, price)
    WHERE available = true;

CREATE INDEX IF NOT EXISTS idx_store_prices_product_price
    ON catalog.store_prices_current (product_key, price)
    WHERE available = true;

CREATE INDEX IF NOT EXISTS idx_store_prices_dt
    ON catalog.store_prices_current (dt DESC);

-- ────────────────────────────────────────────────────────────────────────────
-- 3. Histórico de precios SCD Type 2 (solo inserta nueva fila cuando cambia el precio/promo)
-- ────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS catalog.price_history_scd2 (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    product_key text NOT NULL REFERENCES catalog.products(product_key) ON DELETE CASCADE,
    store       text NOT NULL
                CHECK (store IN ('carrefour', 'coto', 'dia', 'disco', 'jumbo', 'vea')),
    price       numeric(12, 2) NOT NULL CHECK (price >= 50 AND price <= 10000000),
    list_price  numeric(12, 2),
    promo_label text,
    valid_from  date NOT NULL,
    valid_to    date, -- NULL indica intervalo vigente actual
    CONSTRAINT chk_scd2_dates CHECK (valid_to IS NULL OR valid_to >= valid_from)
);

-- Exactamente una versión activa por (product_key, store)
CREATE UNIQUE INDEX IF NOT EXISTS idx_scd2_current_unique
    ON catalog.price_history_scd2 (product_key, store)
    WHERE valid_to IS NULL;

CREATE INDEX IF NOT EXISTS idx_scd2_product_history
    ON catalog.price_history_scd2 (product_key, valid_from DESC);

CREATE INDEX IF NOT EXISTS idx_scd2_store_valid
    ON catalog.price_history_scd2 (store, valid_from DESC);

-- ────────────────────────────────────────────────────────────────────────────
-- 4. Observabilidad de corridas ETL diarias
-- ────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS metrics.etl_runs (
    dt                    date PRIMARY KEY,
    rows_loaded           integer NOT NULL DEFAULT 0,
    products_upserted     integer NOT NULL DEFAULT 0,
    scd2_changes_inserted integer NOT NULL DEFAULT 0,
    stores_fresh          integer NOT NULL DEFAULT 0,
    er_match_rate_pct     numeric(5, 2),
    quality_gate_passed   boolean NOT NULL DEFAULT true,
    metadata              jsonb NOT NULL DEFAULT '{}'::jsonb,
    synced_at             timestamptz NOT NULL DEFAULT now()
);

-- ────────────────────────────────────────────────────────────────────────────
-- 5. Staging interno y función transaccional idempotente SCD Type 2 (solo `service_role`)
-- ────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS private.stg_daily_prices (
    product_key           text NOT NULL,
    ean                   text,
    canonical_group_id    text NOT NULL,
    er_match_method       text NOT NULL,
    name                  text NOT NULL,
    brand                 text NOT NULL DEFAULT '',
    macro_category        text NOT NULL DEFAULT 'otros',
    unit_measure          text NOT NULL DEFAULT '$/item',
    weight_kg             numeric(10, 4),
    volume_liters         numeric(10, 4),
    pack_units            integer,
    image_url             text,
    store                 text NOT NULL,
    store_product_id      text NOT NULL,
    price                 numeric(12, 2) NOT NULL,
    list_price            numeric(12, 2),
    verified_discount_pct numeric(5, 2),
    promo_label           text,
    unit_price_std        numeric(12, 2),
    available             boolean NOT NULL DEFAULT true,
    product_url           text,
    scraped_at            timestamptz
);

CREATE OR REPLACE FUNCTION private.merge_daily_snapshot(
    p_dt date,
    p_meta jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
SET statement_timeout = '10min'
AS $$
DECLARE
    v_rows_loaded       integer := 0;
    v_products_upserted integer := 0;
    v_scd2_inserted     integer := 0;
    v_stores_fresh      integer := 0;
BEGIN
    SELECT count(*), count(DISTINCT store)
      INTO v_rows_loaded, v_stores_fresh
      FROM private.stg_daily_prices;

    IF v_rows_loaded = 0 THEN
        RETURN jsonb_build_object('dt', p_dt, 'rows_loaded', 0, 'skipped', true);
    END IF;

    -- 1) Upsert catálogo canónico (deduplicado por product_key eligiendo menor precio)
    WITH dedup_products AS (
        SELECT DISTINCT ON (product_key)
            product_key,
            ean,
            canonical_group_id,
            er_match_method,
            name,
            brand,
            macro_category,
            unit_measure,
            weight_kg,
            volume_liters,
            pack_units,
            image_url
        FROM private.stg_daily_prices
        ORDER BY product_key, price ASC
    )
    INSERT INTO catalog.products (
        product_key, ean, canonical_group_id, er_match_method,
        name, brand, macro_category, unit_measure,
        weight_kg, volume_liters, pack_units, image_url,
        first_seen_dt, last_seen_dt, updated_at
    )
    SELECT
        product_key, ean, canonical_group_id, er_match_method,
        name, brand, macro_category, unit_measure,
        weight_kg, volume_liters, pack_units, image_url,
        p_dt, p_dt, now()
    FROM dedup_products
    ON CONFLICT (product_key) DO UPDATE SET
        ean                = COALESCE(EXCLUDED.ean, catalog.products.ean),
        canonical_group_id = EXCLUDED.canonical_group_id,
        er_match_method    = EXCLUDED.er_match_method,
        name               = CASE WHEN p_dt >= catalog.products.last_seen_dt THEN EXCLUDED.name ELSE catalog.products.name END,
        brand              = CASE WHEN EXCLUDED.brand <> '' THEN EXCLUDED.brand ELSE catalog.products.brand END,
        macro_category     = CASE WHEN EXCLUDED.macro_category <> 'otros' THEN EXCLUDED.macro_category ELSE catalog.products.macro_category END,
        unit_measure       = EXCLUDED.unit_measure,
        weight_kg          = COALESCE(EXCLUDED.weight_kg, catalog.products.weight_kg),
        volume_liters      = COALESCE(EXCLUDED.volume_liters, catalog.products.volume_liters),
        pack_units         = COALESCE(EXCLUDED.pack_units, catalog.products.pack_units),
        image_url          = COALESCE(EXCLUDED.image_url, catalog.products.image_url),
        first_seen_dt      = LEAST(catalog.products.first_seen_dt, p_dt),
        last_seen_dt       = GREATEST(catalog.products.last_seen_dt, p_dt),
        updated_at         = now();

    GET DIAGNOSTICS v_products_upserted = ROW_COUNT;

    -- 2) Upsert precios vigentes (solo sobreescribe si el snapshot es >= fecha vigente)
    WITH dedup_prices AS (
        SELECT DISTINCT ON (product_key, store)
            product_key,
            store,
            store_product_id,
            price,
            list_price,
            verified_discount_pct,
            promo_label,
            unit_price_std,
            unit_measure,
            available,
            product_url,
            scraped_at
        FROM private.stg_daily_prices
        ORDER BY product_key, store, price ASC
    )
    INSERT INTO catalog.store_prices_current (
        product_key, store, store_product_id, price, list_price,
        verified_discount_pct, promo_label, unit_price_std, unit_measure,
        available, product_url, dt, scraped_at, updated_at
    )
    SELECT
        product_key, store, store_product_id, price, list_price,
        verified_discount_pct, promo_label, unit_price_std, unit_measure,
        available, product_url, p_dt, scraped_at, now()
    FROM dedup_prices
    ON CONFLICT (product_key, store) DO UPDATE SET
        store_product_id      = EXCLUDED.store_product_id,
        price                 = EXCLUDED.price,
        list_price            = EXCLUDED.list_price,
        verified_discount_pct = EXCLUDED.verified_discount_pct,
        promo_label           = EXCLUDED.promo_label,
        unit_price_std        = EXCLUDED.unit_price_std,
        unit_measure          = EXCLUDED.unit_measure,
        available             = EXCLUDED.available,
        product_url           = COALESCE(EXCLUDED.product_url, catalog.store_prices_current.product_url),
        dt                    = EXCLUDED.dt,
        scraped_at            = EXCLUDED.scraped_at,
        updated_at            = now()
    WHERE EXCLUDED.dt >= catalog.store_prices_current.dt;

    -- 3) SCD Type 2 idempotente (ejecutar en orden cronológico para backfill)
    -- 3a) Si se re-ejecuta el mismo día p_dt, actualizar en el lugar
    WITH dedup_prices AS (
        SELECT DISTINCT ON (product_key, store)
            product_key, store, price, list_price, promo_label
        FROM private.stg_daily_prices
        ORDER BY product_key, store, price ASC
    )
    UPDATE catalog.price_history_scd2 h
       SET price       = s.price,
           list_price  = s.list_price,
           promo_label = s.promo_label
      FROM dedup_prices s
     WHERE h.product_key = s.product_key
       AND h.store = s.store
       AND h.valid_to IS NULL
       AND h.valid_from = p_dt
       AND (
           h.price IS DISTINCT FROM s.price
           OR h.list_price IS DISTINCT FROM s.list_price
           OR h.promo_label IS DISTINCT FROM s.promo_label
       );

    -- 3b) Cerrar versión anterior cuando cambió precio/lista/promo en fecha posterior
    WITH dedup_prices AS (
        SELECT DISTINCT ON (product_key, store)
            product_key, store, price, list_price, promo_label
        FROM private.stg_daily_prices
        ORDER BY product_key, store, price ASC
    )
    UPDATE catalog.price_history_scd2 h
       SET valid_to = p_dt - 1
      FROM dedup_prices s
     WHERE h.product_key = s.product_key
       AND h.store = s.store
       AND h.valid_to IS NULL
       AND h.valid_from < p_dt
       AND (
           h.price IS DISTINCT FROM s.price
           OR h.list_price IS DISTINCT FROM s.list_price
           OR h.promo_label IS DISTINCT FROM s.promo_label
       );

    -- 3c) Insertar nueva versión abierta para nuevos productos o precios recién cerrados
    WITH dedup_prices AS (
        SELECT DISTINCT ON (product_key, store)
            product_key, store, price, list_price, promo_label
        FROM private.stg_daily_prices
        ORDER BY product_key, store, price ASC
    )
    INSERT INTO catalog.price_history_scd2 (
        product_key, store, price, list_price, promo_label, valid_from, valid_to
    )
    SELECT
        s.product_key, s.store, s.price, s.list_price, s.promo_label, p_dt, NULL
    FROM dedup_prices s
    WHERE NOT EXISTS (
        SELECT 1
        FROM catalog.price_history_scd2 h
        WHERE h.product_key = s.product_key
          AND h.store = s.store
          AND h.valid_to IS NULL
    );

    GET DIAGNOSTICS v_scd2_inserted = ROW_COUNT;

    -- 4) Registrar observabilidad del ETL
    INSERT INTO metrics.etl_runs (
        dt, rows_loaded, products_upserted, scd2_changes_inserted,
        stores_fresh, er_match_rate_pct, quality_gate_passed, metadata, synced_at
    )
    VALUES (
        p_dt,
        v_rows_loaded,
        v_products_upserted,
        v_scd2_inserted,
        v_stores_fresh,
        NULLIF(p_meta->>'er_match_rate_pct', '')::numeric,
        COALESCE((p_meta->>'quality_gate_passed')::boolean, true),
        coalesce(p_meta, '{}'::jsonb),
        now()
    )
    ON CONFLICT (dt) DO UPDATE SET
        rows_loaded           = EXCLUDED.rows_loaded,
        products_upserted     = EXCLUDED.products_upserted,
        scd2_changes_inserted = EXCLUDED.scd2_changes_inserted,
        stores_fresh          = EXCLUDED.stores_fresh,
        er_match_rate_pct     = EXCLUDED.er_match_rate_pct,
        quality_gate_passed   = EXCLUDED.quality_gate_passed,
        metadata              = EXCLUDED.metadata,
        synced_at             = now();

    -- 5) Limpiar tabla staging
    TRUNCATE TABLE private.stg_daily_prices;

    RETURN jsonb_build_object(
        'dt', p_dt,
        'rows_loaded', v_rows_loaded,
        'products_upserted', v_products_upserted,
        'scd2_changes_inserted', v_scd2_inserted,
        'stores_fresh', v_stores_fresh
    );
END;
$$;

REVOKE ALL ON FUNCTION private.merge_daily_snapshot(date, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.merge_daily_snapshot(date, jsonb) TO service_role;

-- ────────────────────────────────────────────────────────────────────────────
-- 6. Row Level Security (RLS) estricta en todas las tablas
-- ────────────────────────────────────────────────────────────────────────────
ALTER TABLE catalog.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog.store_prices_current ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog.price_history_scd2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE metrics.etl_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.stg_daily_prices ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON catalog.products TO anon, authenticated;
GRANT SELECT ON catalog.store_prices_current TO anon, authenticated;
GRANT SELECT ON catalog.price_history_scd2 TO anon, authenticated;
GRANT SELECT ON metrics.etl_runs TO anon, authenticated;

GRANT ALL ON catalog.products TO service_role;
GRANT ALL ON catalog.store_prices_current TO service_role;
GRANT ALL ON catalog.price_history_scd2 TO service_role;
GRANT ALL ON metrics.etl_runs TO service_role;
GRANT ALL ON private.stg_daily_prices TO service_role;

DROP POLICY IF EXISTS "Public read products" ON catalog.products;
CREATE POLICY "Public read products"
    ON catalog.products
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "Public read current prices" ON catalog.store_prices_current;
CREATE POLICY "Public read current prices"
    ON catalog.store_prices_current
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "Public read price history" ON catalog.price_history_scd2;
CREATE POLICY "Public read price history"
    ON catalog.price_history_scd2
    FOR SELECT
    TO anon, authenticated
    USING (true);

DROP POLICY IF EXISTS "Public read etl metrics" ON metrics.etl_runs;
CREATE POLICY "Public read etl metrics"
    ON metrics.etl_runs
    FOR SELECT
    TO anon, authenticated
    USING (true);
