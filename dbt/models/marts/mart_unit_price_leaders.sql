-- Mart Gold: Ranking Anti-Reduflación (Top 3 más baratos por $/kg y $/L en cada rubro)
WITH ranked AS (
    SELECT
        macro_category,
        unit_measure,
        store,
        product_id,
        name,
        brand_clean AS brand,
        ROUND(price, 2) AS package_price_ars,
        ROUND(unit_price_std, 2) AS unit_price_ars,
        product_url,
        ROW_NUMBER() OVER (
            PARTITION BY macro_category, unit_measure
            ORDER BY unit_price_std ASC, price ASC
        ) AS rank_in_category
    FROM {{ ref('stg_active_silver') }}
    WHERE available = TRUE
      AND unit_measure IN ('$/kg', '$/L')
      AND unit_price_std IS NOT NULL
      AND unit_price_std >= 100.0
      AND macro_category IS NOT NULL
      AND macro_category != 'otros'
)
SELECT
    macro_category,
    unit_measure,
    rank_in_category,
    store,
    product_id,
    name,
    brand,
    package_price_ars,
    unit_price_ars,
    product_url
FROM ranked
WHERE rank_in_category <= 3
ORDER BY macro_category ASC, unit_measure ASC, rank_in_category ASC
