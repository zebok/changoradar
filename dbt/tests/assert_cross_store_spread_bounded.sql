-- Garantiza que ningún match cross-store viole la regla de spread <= 4x ni min > max
SELECT ean_clean, min_price, max_price
FROM {{ ref('mart_cross_store_comparison') }}
WHERE min_price <= 0
   OR max_price < min_price
   OR (max_price / min_price) > 4.01
