-- Snapshot activo con carry-forward: toma la última fecha disponible por cadena
-- dentro de una ventana de 7 días respecto de la fecha global más reciente.
WITH global_latest AS (
    SELECT MAX(dt) AS max_dt
    FROM {{ ref('stg_silver_products') }}
),
latest_per_store AS (
    SELECT
        s.store,
        MAX(s.dt) AS store_latest_dt,
        DATEDIFF('day', MAX(s.dt), g.max_dt) AS freshness_age_days
    FROM {{ ref('stg_silver_products') }} s
    CROSS JOIN global_latest g
    WHERE s.dt >= g.max_dt - INTERVAL 7 DAY
    GROUP BY s.store, g.max_dt
)
SELECT
    s.*,
    l.freshness_age_days
FROM {{ ref('stg_silver_products') }} s
INNER JOIN latest_per_store l
    ON s.store = l.store
   AND s.dt = l.store_latest_dt
