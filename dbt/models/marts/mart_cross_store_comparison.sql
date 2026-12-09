-- Mart Gold: Comparativa Cross-Store por código EAN comercial válido
-- (excluido rango interno GS1 20-29, solo productos presentes en >=2 cadenas con spread <= 4x).
WITH per_store_min AS (
    SELECT
        ean_clean,
        store,
        MIN(price) AS price,
        ARG_MIN(name, price) AS name,
        ARG_MIN(brand_clean, price) AS brand,
        ARG_MIN(macro_category, price) AS macro_category,
        ARG_MIN(product_url, price) AS product_url
    FROM {{ ref('stg_active_silver') }}
    WHERE available = TRUE
      AND ean_clean IS NOT NULL
      AND is_instore_ean = FALSE
    GROUP BY ean_clean, store
),
aggregated AS (
    SELECT
        ean_clean,
        ARG_MIN(name, price) AS product_name,
        ARG_MIN(brand, price) AS brand,
        ARG_MIN(macro_category, price) AS macro_category,
        COUNT(DISTINCT store) AS stores_count,
        ROUND(MIN(price), 2) AS min_price,
        ROUND(MAX(price), 2) AS max_price,
        ROUND(AVG(price), 2) AS avg_price,
        ROUND(MEDIAN(price), 2) AS median_price,
        ARG_MIN(store, price) AS cheapest_store,
        ARG_MAX(store, price) AS most_expensive_store
    FROM per_store_min
    GROUP BY ean_clean
    HAVING COUNT(DISTINCT store) >= 2
)
SELECT
    ean_clean,
    product_name,
    brand,
    macro_category,
    stores_count,
    min_price,
    max_price,
    avg_price,
    median_price,
    cheapest_store,
    most_expensive_store,
    ROUND(((max_price - min_price) / min_price) * 100.0, 1) AS savings_spread_pct
FROM aggregated
WHERE (max_price / min_price) <= 4.0
ORDER BY savings_spread_pct DESC
