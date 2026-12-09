-- Garantiza que todos los precios en staging estén dentro de la banda de sanidad ARS
SELECT store, product_id, price
FROM {{ ref('stg_silver_products') }}
WHERE price <= 0 OR price > 10000000
