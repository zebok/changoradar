-- Mart Gold: Auditoría de Promociones "Caza-bobos"
-- Detecta productos con descuento >= 10% cuyo precio final sigue siendo >5% más caro
-- que el precio regular en otra cadena para el mismo EAN comercial.
WITH cheapest_rival AS (
    SELECT
        ean_clean,
        ARG_MIN(store, price) AS rival_store,
        MIN(price) AS rival_price,
        ARG_MIN(product_url, price) AS rival_url
    FROM {{ ref('stg_active_silver') }}
    WHERE available = TRUE
      AND ean_clean IS NOT NULL
      AND is_instore_ean = FALSE
    GROUP BY ean_clean
    HAVING COUNT(DISTINCT store) >= 2
)
SELECT
    p.store AS promo_store,
    p.name AS product_name,
    p.ean_clean,
    p.macro_category,
    ROUND(p.list_price, 2) AS advertised_list_price,
    ROUND(p.price, 2) AS promo_price,
    ROUND(p.verified_discount_pct, 1) AS advertised_discount_pct,
    r.rival_store,
    ROUND(r.rival_price, 2) AS rival_price,
    ROUND(((p.price - r.rival_price) / r.rival_price) * 100.0, 1) AS overprice_vs_rival_pct,
    p.product_url AS promo_url,
    r.rival_url
FROM {{ ref('stg_active_silver') }} p
INNER JOIN cheapest_rival r
    ON p.ean_clean = r.ean_clean
   AND p.store != r.rival_store
WHERE p.available = TRUE
  AND p.verified_discount_pct >= 10.0
  AND p.price > r.rival_price * 1.05
  AND (p.price / r.rival_price) <= 4.0
ORDER BY overprice_vs_rival_pct DESC
