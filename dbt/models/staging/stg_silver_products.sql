WITH raw_silver AS (
    SELECT
        CAST(dt AS DATE) AS dt,
        LOWER(TRIM(CAST(store AS VARCHAR))) AS store,
        TRIM(CAST(product_id AS VARCHAR)) AS product_id,
        TRIM(CAST(sku_id AS VARCHAR)) AS sku_id,
        NULLIF(TRIM(CAST(ean_clean AS VARCHAR)), '') AS ean_clean,
        TRIM(CAST(name AS VARCHAR)) AS name,
        COALESCE(NULLIF(TRIM(CAST(name_clean AS VARCHAR)), ''), LOWER(TRIM(CAST(name AS VARCHAR)))) AS name_clean,
        NULLIF(TRIM(CAST(brand AS VARCHAR)), '') AS brand,
        COALESCE(NULLIF(TRIM(CAST(brand_clean AS VARCHAR)), ''), LOWER(TRIM(COALESCE(CAST(brand AS VARCHAR), '')))) AS brand_clean,
        NULLIF(TRIM(CAST(category AS VARCHAR)), '') AS category,
        COALESCE(
            NULLIF(TRIM(CAST({{ optional_source_col('lakehouse', 'silver_products', 'macro_category', 'NULL::VARCHAR') }} AS VARCHAR)), ''),
            {{ infer_macro_category_sql('category', 'name_clean') }}
        ) AS macro_category,
        NULLIF(TRIM(CAST(image_url AS VARCHAR)), '') AS image_url,
        NULLIF(TRIM(CAST(product_url AS VARCHAR)), '') AS product_url,
        CAST(price AS DOUBLE) AS price,
        CAST(list_price AS DOUBLE) AS list_price,
        NULLIF(TRIM(CAST({{ optional_source_col('lakehouse', 'silver_products', 'promo_label', 'NULL::VARCHAR') }} AS VARCHAR)), '') AS promo_label,
        COALESCE(CAST(available AS BOOLEAN), TRUE) AS available,
        CAST(weight_kg AS DOUBLE) AS weight_kg,
        CAST(volume_liters AS DOUBLE) AS volume_liters,
        CAST(pack_units AS BIGINT) AS pack_units,
        CAST(unit_price_std AS DOUBLE) AS unit_price_std,
        COALESCE(NULLIF(TRIM(CAST(unit_measure AS VARCHAR)), ''), '$/item') AS unit_measure,
        CAST(verified_discount_pct AS DOUBLE) AS verified_discount_pct,
        CAST(scraped_at AS TIMESTAMPTZ) AS scraped_at
    FROM {{ source('lakehouse', 'silver_products') }}
    WHERE price IS NOT NULL
      AND price >= 50.0
      AND price <= 10000000.0
      AND store IS NOT NULL
      AND LOWER(TRIM(CAST(store AS VARCHAR))) IN ('carrefour', 'coto', 'dia', 'disco', 'jumbo', 'vea')
      AND product_id IS NOT NULL
),
deduped AS (
    SELECT
        *,
        CASE
            WHEN ean_clean IS NOT NULL AND LENGTH(ean_clean) = 13 AND LEFT(ean_clean, 1) = '2' THEN TRUE
            WHEN ean_clean IS NULL THEN TRUE
            ELSE FALSE
        END AS is_instore_ean,
        CASE
            WHEN ean_clean IS NOT NULL AND NOT (LENGTH(ean_clean) = 13 AND LEFT(ean_clean, 1) = '2')
                THEN 'ean:' || ean_clean
            ELSE 'sku:' || store || ':' || product_id
        END AS product_key,
        ROW_NUMBER() OVER (
            PARTITION BY dt, store, product_id
            ORDER BY price ASC, scraped_at DESC NULLS LAST
        ) AS _rn
    FROM raw_silver
)
SELECT
    dt,
    store,
    product_id,
    sku_id,
    product_key,
    ean_clean,
    is_instore_ean,
    name,
    name_clean,
    brand,
    brand_clean,
    category,
    macro_category,
    image_url,
    product_url,
    price,
    list_price,
    promo_label,
    available,
    weight_kg,
    volume_liters,
    pack_units,
    unit_price_std,
    unit_measure,
    verified_discount_pct,
    scraped_at
FROM deduped
WHERE _rn = 1
