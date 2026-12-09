-- Mart Gold: Variaciones Históricas de Precio por (store, product_id)
WITH per_product AS (
    SELECT
        store,
        product_id,
        ARG_MAX(name, dt) AS product_name,
        ARG_MAX(brand_clean, dt) AS brand,
        ARG_MAX(macro_category, dt) AS macro_category,
        ARG_MAX(ean_clean, dt) AS ean_clean,
        MIN(dt) AS start_date,
        MAX(dt) AS end_date,
        COUNT(DISTINCT dt) AS days_observed,
        ARG_MIN(price, dt) AS start_price,
        ARG_MAX(price, dt) AS end_price,
        MIN(price) AS min_period_price,
        MAX(price) AS max_period_price
    FROM {{ ref('stg_silver_products') }}
    WHERE available = TRUE
    GROUP BY store, product_id
    HAVING COUNT(DISTINCT dt) >= 2
)
SELECT
    store,
    product_id,
    product_name,
    brand,
    macro_category,
    ean_clean,
    start_date,
    end_date,
    days_observed,
    ROUND(start_price, 2) AS start_price,
    ROUND(end_price, 2) AS end_price,
    ROUND(min_period_price, 2) AS min_period_price,
    ROUND(max_period_price, 2) AS max_period_price,
    ROUND(((end_price - start_price) / start_price) * 100.0, 2) AS change_pct
FROM per_product
WHERE start_price > 0
  AND (GREATEST(end_price, start_price) / LEAST(end_price, start_price)) <= 4.0
ORDER BY ABS(change_pct) DESC
