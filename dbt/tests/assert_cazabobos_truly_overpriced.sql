-- Garantiza que toda alerta caza-bobos tenga efectivamente sobreprecio > 5% vs el rival
SELECT promo_store, ean_clean, promo_price, rival_price
FROM {{ ref('mart_cazabobos_audit') }}
WHERE promo_price <= rival_price * 1.05
   OR promo_store = rival_store
