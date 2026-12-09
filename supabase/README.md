# ChangoRadar — Supabase Backend (Fase 1: Catalog + SCD Type 2 + RPCs)

Diseño **\$0/mes** optimizado para Supabase Free Tier (500 MB):
- **`catalog.products`**: catálogo canónico con Entity Resolution (`ean:*` / `er:*`), búsqueda Full-Text en español (`tsvector` + GIN) y fuzzy matching (`pg_trgm`).
- **`catalog.store_prices_current`**: precios vigentes por cadena con columna `province` reservada para futura expansión nacional.
- **`catalog.price_history_scd2`**: histórico **SCD Type 2** (solo inserta nueva fila cuando cambia precio, precio de lista o promo — comprime 54+ días a ~25–45 MB).
- **`metrics.etl_runs`**: observabilidad de cada sincronización diaria.
- **5 RPCs públicas (`public.*`)**: `buscar_productos`, `comparar_producto`, `historial_precio`, `optimizar_lista`, `evaluar_promo` (todas `SECURITY INVOKER` respetando RLS de solo lectura pública).

## Setup en 2 pasos (proyecto Supabase Free)

1. Creá un proyecto gratuito en [supabase.com](https://supabase.com) y aplicá las migraciones:
   ```bash
   # Opción A: Supabase CLI
   supabase link --project-ref <tu-project-ref>
   supabase db push

   # Opción B: psql directo con tu Connection String (Session Pooler o Direct)
   psql "$SUPABASE_DB_URL" -f supabase/migrations/20261209000100_init_catalog_scd2.sql
   psql "$SUPABASE_DB_URL" -f supabase/migrations/20261209000200_public_rpcs.sql
   ```

2. Cargá los 54+ días históricos desde tu Lakehouse local (o sincronizá solo hoy):
   ```bash
   # Backfill completo cronológico (idempotente, ~10-20s con COPY)
   uv run scraper supabase sync --backfill --data-dir data/scraper-precios

   # Sync diario normal (última partición)
   uv run scraper supabase sync --data-dir data/scraper-precios
   ```

3. *(Opcional)* Agregá `SUPABASE_DB_URL` como secret en GitHub Actions (`zebok/changoradar`) para que `.github/workflows/daily-etl.yml` sincronice Supabase automáticamente cada mañana.
