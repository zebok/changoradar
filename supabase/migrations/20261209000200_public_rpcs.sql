-- ============================================================================
-- ChangoRadar — Fase 1: 5 RPCs Públicas (PWA + Futuro Remote MCP Server)
-- Todas usan SECURITY INVOKER + SET search_path = '' respetando RLS.
-- Expuestas en `public.*` para funcionar out-of-the-box en Supabase Free Tier.
-- ============================================================================

-- ────────────────────────────────────────────────────────────────────────────
-- RPC 1: buscar_productos (FTS español + fallback trigram fuzzy + filtros)
-- ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.buscar_productos(
    p_query     text DEFAULT NULL,
    p_category  text DEFAULT NULL,
    p_stores    text[] DEFAULT NULL,
    p_max_price numeric DEFAULT NULL,
    p_limit     integer DEFAULT 25
)
RETURNS TABLE (
    product_key     text,
    ean             text,
    name            text,
    brand           text,
    macro_category  text,
    unit_measure    text,
    image_url       text,
    er_match_method text,
    stores_count    integer,
    min_price       numeric,
    max_price       numeric,
    spread_pct      numeric,
    best_store      text,
    best_unit_price numeric,
    max_discount    numeric,
    stores          jsonb,
    rank_score      real
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_raw_q      text := NULLIF(trim(coalesce(p_query, '')), '');
    v_norm_q     text := lower(catalog.immutable_unaccent(trim(coalesce(p_query, ''))));
    v_safe_limit integer := LEAST(GREATEST(coalesce(p_limit, 25), 1), 100);
    v_tsq        tsquery;
BEGIN
    IF v_raw_q IS NULL THEN
        RETURN QUERY
        SELECT
            p.product_key,
            p.ean,
            p.name,
            p.brand,
            p.macro_category,
            p.unit_measure,
            p.image_url,
            p.er_match_method,
            count(DISTINCT sp.store)::integer AS stores_count,
            min(sp.price) AS min_price,
            max(sp.price) AS max_price,
            round(((max(sp.price) - min(sp.price)) / NULLIF(min(sp.price), 0)) * 100.0, 1) AS spread_pct,
            (array_agg(sp.store ORDER BY sp.price ASC))[1] AS best_store,
            (array_agg(sp.unit_price_std ORDER BY sp.price ASC))[1] AS best_unit_price,
            coalesce(max(sp.verified_discount_pct), 0.0) AS max_discount,
            jsonb_object_agg(
                sp.store,
                jsonb_strip_nulls(jsonb_build_object(
                    'p', sp.price,
                    'lp', sp.list_price,
                    'd', sp.verified_discount_pct,
                    'pl', sp.promo_label,
                    'up', sp.unit_price_std,
                    'url', sp.product_url,
                    'dt', sp.dt
                ))
            ) AS stores,
            1.0::real AS rank_score
        FROM catalog.products p
        INNER JOIN catalog.store_prices_current sp
            ON sp.product_key = p.product_key
           AND sp.available = true
           AND (p_stores IS NULL OR sp.store = ANY(p_stores))
        WHERE (p_category IS NULL OR p.macro_category = p_category)
        GROUP BY
            p.product_key, p.ean, p.name, p.brand, p.macro_category,
            p.unit_measure, p.image_url, p.er_match_method
        HAVING (p_max_price IS NULL OR min(sp.price) <= p_max_price)
           AND (count(DISTINCT sp.store) = 1 OR max(sp.price) / NULLIF(min(sp.price), 0) <= 4.0)
        ORDER BY stores_count DESC, min_price ASC
        LIMIT v_safe_limit;
        RETURN;
    END IF;

    v_tsq := websearch_to_tsquery('spanish', v_norm_q);

    RETURN QUERY
    WITH fts_hits AS (
        -- Rama 1: índice GIN FTS español + índice B-Tree EAN (resuelve en ~5 ms)
        SELECT
            p.product_key,
            p.ean,
            p.name,
            p.brand,
            p.macro_category,
            p.unit_measure,
            p.image_url,
            p.er_match_method,
            CASE
                WHEN p.ean = v_raw_q THEN 10.0::real
                ELSE (
                    coalesce(ts_rank(p.search_vector, v_tsq), 0.0) * 2.0
                    + extensions.similarity(p.search_text, v_norm_q)
                )::real
            END AS rank_score
        FROM catalog.products p
        WHERE (p_category IS NULL OR p.macro_category = p_category)
          AND (
              p.ean = v_raw_q
              OR p.search_vector @@ v_tsq
          )
        LIMIT 250
    ),
    trgm_hits AS (
        -- Rama 2: fallback trigram GIN solo si FTS encontró pocos resultados (typos / marcas cortas)
        SELECT
            p.product_key,
            p.ean,
            p.name,
            p.brand,
            p.macro_category,
            p.unit_measure,
            p.image_url,
            p.er_match_method,
            extensions.similarity(p.search_text, v_norm_q)::real AS rank_score
        FROM catalog.products p
        WHERE (SELECT count(*) FROM fts_hits) < 15
          AND (p_category IS NULL OR p.macro_category = p_category)
          AND (
              p.search_text LIKE '%' || v_norm_q || '%'
              OR p.search_text OPERATOR(extensions.%) v_norm_q
          )
        LIMIT 120
    ),
    matched_products AS (
        SELECT DISTINCT ON (u.product_key)
            u.product_key, u.ean, u.name, u.brand, u.macro_category,
            u.unit_measure, u.image_url, u.er_match_method, u.rank_score
        FROM (
            SELECT * FROM fts_hits
            UNION ALL
            SELECT * FROM trgm_hits
        ) u
        ORDER BY u.product_key, u.rank_score DESC
    ),
    priced AS (
        SELECT
            mp.product_key,
            mp.ean,
            mp.name,
            mp.brand,
            mp.macro_category,
            mp.unit_measure,
            mp.image_url,
            mp.er_match_method,
            mp.rank_score,
            count(DISTINCT sp.store)::integer AS stores_count,
            min(sp.price) AS min_price,
            max(sp.price) AS max_price,
            round(((max(sp.price) - min(sp.price)) / NULLIF(min(sp.price), 0)) * 100.0, 1) AS spread_pct,
            (array_agg(sp.store ORDER BY sp.price ASC))[1] AS best_store,
            (array_agg(sp.unit_price_std ORDER BY sp.price ASC))[1] AS best_unit_price,
            coalesce(max(sp.verified_discount_pct), 0.0) AS max_discount,
            jsonb_object_agg(
                sp.store,
                jsonb_strip_nulls(jsonb_build_object(
                    'p', sp.price,
                    'lp', sp.list_price,
                    'd', sp.verified_discount_pct,
                    'pl', sp.promo_label,
                    'up', sp.unit_price_std,
                    'url', sp.product_url,
                    'dt', sp.dt
                ))
            ) AS stores
        FROM matched_products mp
        INNER JOIN catalog.store_prices_current sp
            ON sp.product_key = mp.product_key
           AND sp.available = true
           AND (p_stores IS NULL OR sp.store = ANY(p_stores))
        GROUP BY
            mp.product_key, mp.ean, mp.name, mp.brand, mp.macro_category,
            mp.unit_measure, mp.image_url, mp.er_match_method, mp.rank_score
        HAVING (p_max_price IS NULL OR min(sp.price) <= p_max_price)
           AND (count(DISTINCT sp.store) = 1 OR max(sp.price) / NULLIF(min(sp.price), 0) <= 4.0)
    )
    SELECT
        pr.product_key, pr.ean, pr.name, pr.brand, pr.macro_category, pr.unit_measure, pr.image_url,
        pr.er_match_method, pr.stores_count, pr.min_price, pr.max_price, pr.spread_pct,
        pr.best_store, pr.best_unit_price, pr.max_discount, pr.stores, pr.rank_score
    FROM priced pr
    ORDER BY pr.rank_score DESC, pr.stores_count DESC, pr.min_price ASC
    LIMIT v_safe_limit;
END;
$$;

-- ────────────────────────────────────────────────────────────────────────────
-- RPC 2: comparar_producto (comparativa lado a lado por product_key o EAN)
-- ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.comparar_producto(
    p_product_key text
)
RETURNS TABLE (
    product_key           text,
    ean                   text,
    name                  text,
    brand                 text,
    macro_category        text,
    store                 text,
    price                 numeric,
    list_price            numeric,
    verified_discount_pct numeric,
    promo_label           text,
    unit_price_std        numeric,
    unit_measure          text,
    savings_vs_max_ars    numeric,
    savings_vs_max_pct    numeric,
    is_cheapest           boolean,
    product_url           text,
    dt                    date
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH target AS (
        SELECT p.product_key, p.ean, p.name, p.brand, p.macro_category
        FROM catalog.products p
        WHERE p.product_key = p_product_key
           OR p.ean = p_product_key
           OR p.product_key = 'ean:' || p_product_key
        LIMIT 1
    ),
    offers AS (
        SELECT
            t.product_key,
            t.ean,
            t.name,
            t.brand,
            t.macro_category,
            sp.store,
            sp.price,
            sp.list_price,
            sp.verified_discount_pct,
            sp.promo_label,
            sp.unit_price_std,
            sp.unit_measure,
            sp.product_url,
            sp.dt,
            min(sp.price) OVER () AS min_p,
            max(sp.price) OVER () AS max_p
        FROM target t
        INNER JOIN catalog.store_prices_current sp
            ON sp.product_key = t.product_key
           AND sp.available = true
    )
    SELECT
        product_key,
        ean,
        name,
        brand,
        macro_category,
        store,
        price,
        list_price,
        verified_discount_pct,
        promo_label,
        unit_price_std,
        unit_measure,
        round(max_p - price, 2) AS savings_vs_max_ars,
        round(((max_p - price) / NULLIF(max_p, 0)) * 100.0, 1) AS savings_vs_max_pct,
        (price = min_p) AS is_cheapest,
        product_url,
        dt
    FROM offers
    ORDER BY price ASC, store ASC;
$$;

-- ────────────────────────────────────────────────────────────────────────────
-- RPC 3: historial_precio (serie SCD Type 2 para gráficos Tremor AreaChart)
-- ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.historial_precio(
    p_product_key text,
    p_days        integer DEFAULT 60
)
RETURNS TABLE (
    product_key text,
    store       text,
    price       numeric,
    list_price  numeric,
    promo_label text,
    valid_from  date,
    valid_to    date,
    is_current  boolean
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    WITH target AS (
        SELECT p.product_key
        FROM catalog.products p
        WHERE p.product_key = p_product_key
           OR p.ean = p_product_key
           OR p.product_key = 'ean:' || p_product_key
        LIMIT 1
    )
    SELECT
        h.product_key,
        h.store,
        h.price,
        h.list_price,
        h.promo_label,
        h.valid_from,
        h.valid_to,
        (h.valid_to IS NULL) AS is_current
    FROM target t
    INNER JOIN catalog.price_history_scd2 h
        ON h.product_key = t.product_key
    WHERE h.valid_to IS NULL
       OR h.valid_to >= (CURRENT_DATE - LEAST(GREATEST(coalesce(p_days, 60), 1), 365))
    ORDER BY h.valid_from ASC, h.store ASC;
$$;

-- ────────────────────────────────────────────────────────────────────────────
-- RPC 4: optimizar_lista (optimizador exacto 1 súper / 2 súper / compra partida)
-- Input: p_items = [{"product_key": "ean:779...", "qty": 2}, ...]
-- ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.optimizar_lista(
    p_items          jsonb,
    p_max_stores     integer DEFAULT 2,
    p_allowed_stores text[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_all_stores   text[] := COALESCE(p_allowed_stores, ARRAY['carrefour', 'coto', 'dia', 'disco', 'jumbo', 'vea']);
    v_result       jsonb;
BEGIN
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RETURN jsonb_build_object(
            'items_requested', 0,
            'best_single_store', NULL,
            'best_multi_store', NULL,
            'optimal_split', NULL
        );
    END IF;

    WITH req_items AS (
        SELECT
            coalesce(p.product_key, raw_item->>'product_key') AS product_key,
            GREATEST(coalesce((raw_item->>'qty')::numeric, 1), 1) AS qty
        FROM jsonb_array_elements(p_items) AS raw_item
        LEFT JOIN catalog.products p
            ON p.product_key = raw_item->>'product_key'
            OR p.ean = raw_item->>'product_key'
            OR p.product_key = 'ean:' || (raw_item->>'product_key')
    ),
    req_dedup AS (
        SELECT product_key, sum(qty) AS qty
        FROM req_items
        GROUP BY product_key
    ),
    prices AS (
        SELECT
            r.product_key,
            r.qty,
            sp.store,
            sp.price,
            round(sp.price * r.qty, 2) AS line_total
        FROM req_dedup r
        INNER JOIN catalog.store_prices_current sp
            ON sp.product_key = r.product_key
           AND sp.available = true
           AND sp.store = ANY(v_all_stores)
    ),
    -- 1 súper: evaluar cada cadena individualmente
    single_store AS (
        SELECT
            store,
            count(DISTINCT product_key)::integer AS items_covered,
            round(sum(line_total), 2) AS total_ars
        FROM prices
        GROUP BY store
        ORDER BY items_covered DESC, total_ars ASC
        LIMIT 1
    ),
    -- 2 súper: evaluar los C(6,2)=15 pares exactos
    store_pairs AS (
        SELECT s1 AS store_a, s2 AS store_b
        FROM unnest(v_all_stores) AS s1
        CROSS JOIN unnest(v_all_stores) AS s2
        WHERE s1 < s2
    ),
    pair_best_per_item AS (
        SELECT
            sp.store_a,
            sp.store_b,
            p.product_key,
            min(p.line_total) AS best_line_total,
            (array_agg(p.store ORDER BY p.line_total ASC))[1] AS chosen_store
        FROM store_pairs sp
        INNER JOIN prices p
            ON p.store IN (sp.store_a, sp.store_b)
        GROUP BY sp.store_a, sp.store_b, p.product_key
    ),
    best_pair AS (
        SELECT
            ARRAY[store_a, store_b] AS stores,
            count(DISTINCT product_key)::integer AS items_covered,
            round(sum(best_line_total), 2) AS total_ars
        FROM pair_best_per_item
        GROUP BY store_a, store_b
        ORDER BY items_covered DESC, total_ars ASC
        LIMIT 1
    ),
    -- Compra partida óptima (sin límite de cadenas)
    split_best AS (
        SELECT DISTINCT ON (product_key)
            product_key,
            qty,
            store,
            price,
            line_total
        FROM prices
        ORDER BY product_key, line_total ASC, store ASC
    ),
    split_summary AS (
        SELECT
            count(DISTINCT product_key)::integer AS items_covered,
            round(coalesce(sum(line_total), 0), 2) AS total_ars,
            array_agg(DISTINCT store ORDER BY store) AS stores,
            jsonb_agg(jsonb_build_object(
                'product_key', product_key,
                'qty', qty,
                'store', store,
                'unit_price', price,
                'line_total', line_total
            ) ORDER BY store, product_key) AS breakdown
        FROM split_best
    )
    SELECT jsonb_build_object(
        'items_requested', (SELECT count(*) FROM req_dedup),
        'max_stores', LEAST(GREATEST(coalesce(p_max_stores, 2), 1), 6),
        'best_single_store', (
            SELECT jsonb_build_object(
                'store', store,
                'items_covered', items_covered,
                'total_ars', total_ars
            ) FROM single_store
        ),
        'best_two_stores', (
            SELECT jsonb_build_object(
                'stores', stores,
                'items_covered', items_covered,
                'total_ars', total_ars
            ) FROM best_pair
        ),
        'optimal_split', (
            SELECT jsonb_build_object(
                'stores', coalesce(stores, ARRAY[]::text[]),
                'items_covered', items_covered,
                'total_ars', total_ars,
                'breakdown', coalesce(breakdown, '[]'::jsonb)
            ) FROM split_summary
        )
    )
    INTO v_result;

    RETURN v_result;
END;
$$;

-- ────────────────────────────────────────────────────────────────────────────
-- RPC 5: evaluar_promo (auditoría real vs mediana y mínimo del mercado)
-- ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.evaluar_promo(
    p_query      text,
    p_list_price numeric,
    p_promo_type text DEFAULT 'direct',
    p_direct_pct numeric DEFAULT 0,
    p_bank_pct   numeric DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_unit_after_promo numeric;
    v_effective_price  numeric;
    v_min_units        integer := 1;
    v_market_min       numeric;
    v_market_median    numeric;
    v_cheapest_store   text;
    v_sample_size      integer := 0;
    v_diff_vs_median   numeric;
    v_verdict          text;
BEGIN
    IF p_list_price IS NULL OR p_list_price <= 0 THEN
        RETURN jsonb_build_object('error', 'El precio de lista debe ser mayor a 0');
    END IF;

    CASE lower(coalesce(p_promo_type, 'direct'))
        WHEN '2do_50' THEN v_unit_after_promo := p_list_price * 0.75; v_min_units := 2;
        WHEN '2do_70' THEN v_unit_after_promo := p_list_price * 0.65; v_min_units := 2;
        WHEN '2do_80' THEN v_unit_after_promo := p_list_price * 0.60; v_min_units := 2;
        WHEN '2x1'    THEN v_unit_after_promo := p_list_price * 0.50; v_min_units := 2;
        WHEN '3x2'    THEN v_unit_after_promo := p_list_price * (2.0 / 3.0); v_min_units := 3;
        WHEN '4x3'    THEN v_unit_after_promo := p_list_price * 0.75; v_min_units := 4;
        ELSE
            v_unit_after_promo := p_list_price * (1.0 - LEAST(GREATEST(coalesce(p_direct_pct, 0), 0), 90) / 100.0);
            v_min_units := 1;
    END CASE;

    v_effective_price := round(
        v_unit_after_promo * (1.0 - LEAST(GREATEST(coalesce(p_bank_pct, 0), 0), 80) / 100.0),
        2
    );

    WITH norm AS (
        SELECT lower(catalog.immutable_unaccent(trim(coalesce(p_query, '')))) AS q
    ),
    refs AS (
        SELECT sp.store, sp.price
        FROM catalog.products p
        CROSS JOIN norm n
        INNER JOIN catalog.store_prices_current sp
            ON sp.product_key = p.product_key
           AND sp.available = true
        WHERE n.q <> ''
          AND (
              p.ean = trim(p_query)
              OR p.search_vector @@ websearch_to_tsquery('spanish', n.q)
              OR p.search_text LIKE '%' || n.q || '%'
          )
        ORDER BY
            (p.ean = trim(p_query)) DESC,
            extensions.similarity(p.search_text, n.q) DESC
        LIMIT 40
    )
    SELECT
        min(price),
        round(percentile_cont(0.5) WITHIN GROUP (ORDER BY price)::numeric, 2),
        (array_agg(store ORDER BY price ASC))[1],
        count(*)::integer
    INTO v_market_min, v_market_median, v_cheapest_store, v_sample_size
    FROM refs;

    IF v_market_median IS NULL OR v_sample_size = 0 THEN
        v_verdict := 'SIN REFERENCIA DE MERCADO';
        v_diff_vs_median := NULL;
    ELSE
        v_diff_vs_median := round(((v_effective_price - v_market_median) / v_market_median) * 100.0, 1);
        IF v_effective_price <= v_market_min * 0.95 THEN
            v_verdict := 'EXCELENTE OPORTUNIDAD';
        ELSIF v_diff_vs_median <= -5.0 THEN
            v_verdict := 'BUENA OFERTA';
        ELSIF v_diff_vs_median <= 5.0 THEN
            v_verdict := 'PRECIO DE MERCADO';
        ELSE
            v_verdict := 'CAZABOBOS / CARA';
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'query', p_query,
        'list_price', round(p_list_price, 2),
        'promo_type', lower(coalesce(p_promo_type, 'direct')),
        'min_units', v_min_units,
        'effective_unit_price', v_effective_price,
        'total_discount_pct', round(((p_list_price - v_effective_price) / p_list_price) * 100.0, 1),
        'market_min_price', v_market_min,
        'market_median_price', v_market_median,
        'cheapest_rival_store', v_cheapest_store,
        'sample_size', v_sample_size,
        'diff_vs_median_pct', v_diff_vs_median,
        'verdict', v_verdict
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.buscar_productos(text, text, text[], numeric, integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.comparar_producto(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.historial_precio(text, integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.optimizar_lista(jsonb, integer, text[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evaluar_promo(text, numeric, text, numeric, numeric) TO anon, authenticated;
