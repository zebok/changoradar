-- Mart Gold: Competitividad e Índice Relativo de Precios por Supermercado (100 = mediana mercado)
WITH shared AS (
    SELECT
        ean_clean,
        median_price AS market_median_price,
        min_price AS market_min_price
    FROM {{ ref('mart_cross_store_comparison') }}
),
store_vs_market AS (
    SELECT
        p.store,
        p.ean_clean,
        MIN(p.price) AS store_price,
        (MIN(p.price) / s.market_median_price) * 100.0 AS price_index_vs_median,
        CASE WHEN MIN(p.price) <= s.market_min_price * 1.001 THEN 1 ELSE 0 END AS is_cheapest
    FROM {{ ref('stg_active_silver') }} p
    INNER JOIN shared s ON p.ean_clean = s.ean_clean
    WHERE p.available = TRUE
    GROUP BY p.store, p.ean_clean, s.market_median_price, s.market_min_price
),
catalog_stats AS (
    SELECT
        store,
        COUNT(*) AS catalog_products,
        ROUND(AVG(price), 2) AS avg_price_ars,
        ROUND(MEDIAN(price), 2) AS median_price_ars,
        ROUND(AVG(COALESCE(verified_discount_pct, 0)), 2) AS avg_discount_pct,
        SUM(CASE WHEN verified_discount_pct >= 15.0 THEN 1 ELSE 0 END) AS deals_15pct_plus
    FROM {{ ref('stg_active_silver') }}
    WHERE available = TRUE
    GROUP BY store
)
SELECT
    c.store,
    c.catalog_products,
    c.avg_price_ars,
    c.median_price_ars,
    c.avg_discount_pct,
    COALESCE(COUNT(m.ean_clean), 0) AS comparable_eans,
    COALESCE(SUM(m.is_cheapest), 0) AS times_cheapest,
    ROUND(COALESCE(AVG(m.is_cheapest) * 100.0, 0.0), 1) AS win_rate_pct,
    ROUND(COALESCE(AVG(m.price_index_vs_median), 100.0), 2) AS price_index_vs_median,
    c.deals_15pct_plus
FROM catalog_stats c
LEFT JOIN store_vs_market m ON c.store = m.store
GROUP BY
    c.store,
    c.catalog_products,
    c.avg_price_ars,
    c.median_price_ars,
    c.avg_discount_pct,
    c.deals_15pct_plus
ORDER BY price_index_vs_median ASC, win_rate_pct DESC
