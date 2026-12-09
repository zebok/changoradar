# 🛒 ChangoRadar — Open Lakehouse, Analítica SQL y Comparador de Precios AR

[![Web App (PWA)](https://img.shields.io/badge/Web%20App-ChangoRadar%20PWA-0f766e?logo=githubpages&logoColor=white)](https://zebok.github.io/changoradar/)
[![Hugging Face Datasets](https://img.shields.io/badge/Open%20Lakehouse-HF%20Datasets-FFD21E?logo=huggingface&logoColor=black)](https://huggingface.co/datasets/zebok8/changoradar)
[![CI](https://github.com/zebok/changoradar/actions/workflows/ci.yml/badge.svg)](https://github.com/zebok/changoradar/actions/workflows/ci.yml)
[![Daily ETL](https://github.com/zebok/changoradar/actions/workflows/daily-etl.yml/badge.svg)](https://github.com/zebok/changoradar/actions/workflows/daily-etl.yml)
[![Python 3.12+](https://img.shields.io/badge/Python-3.12%2B-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![Polars](https://img.shields.io/badge/ETL-Polars%20%2B%20Parquet-0f766e)](https://pola.rs/)
[![DuckDB](https://img.shields.io/badge/Analytics-DuckDB%20SQL-FFF000?logo=duckdb&logoColor=black)](https://duckdb.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)

**ChangoRadar** es un **Lakehouse abierto en Apache Parquet**, motor analítico **DuckDB SQL** y **Web App / PWA offline** para monitorear y comparar precios diarios en **6 cadenas de supermercados de Argentina**: **Carrefour, Coto, Dia, Disco, Jumbo y Vea** — todo operando a **\$0/mes**.

- **Web App en vivo (PWA instalable y offline):** https://zebok.github.io/changoradar/
- **Dataset abierto diario (54+ días · ~40.000+ productos/día):** https://huggingface.co/datasets/zebok8/changoradar

> **Aviso:** los precios provienen de los catálogos públicos online oficiales de cada cadena y tienen carácter estrictamente referencial (pueden variar por sucursal física o localidad).

---

## Consultar el dataset abierto en 10 segundos (DuckDB, sin descargar todo)

Cualquier persona, analista o agente puede consultar el Lakehouse Parquet directo desde Hugging Face:

```sql
SELECT
    store,
    COUNT(*) AS skus,
    ROUND(MEDIAN(price), 2) AS median_price_ars
FROM read_parquet('hf://datasets/zebok8/changoradar/silver/dt=2026-12-09/products.parquet')
GROUP BY store
ORDER BY median_price_ars ASC;
```

---

## Arquitectura End-to-End (\$0/mes)

```mermaid
flowchart LR
    subgraph Sources["Fuentes Públicas (6 Cadenas)"]
        VTEX["VTEX Intelligent Search (Carrefour, Jumbo, Disco, Vea, Dia)"]
        COTO["Constructor.io (Coto Digital)"]
    end

    subgraph ETL["GitHub Actions — Cron Diario 06:00 ART ($0)"]
        PULL["HF Pull incremental (35 días Silver)"]
        EXT["Extractores Async + Rate Limit + Circuit Breaker (--fmcg --pages 0)"]
        MED["Medallion Parquet ZSTD: Bronze → Silver (+$/kg-L + Carry-Forward) → Gold"]
        QG["Quality Gate Fail-Closed (4 reglas)"]
    end

    subgraph Serve["Distribución y Consumo ($0)"]
        HF["Hugging Face Datasets (zebok8/changoradar · Lakehouse histórico)"]
        PWA["GitHub Pages (PWA Offline + JSON compacto)"]
        DUCK["DuckDB SQL (sql/*.sql o hf://)"]
        API["FastAPI Local / Docker (/v1 + /docs)"]
    end

    VTEX --> EXT
    COTO --> EXT
    PULL --> MED
    EXT --> MED --> QG
    QG --> HF
    QG --> PWA
    HF --> DUCK
    MED --> API
```

### Decisiones de Ingeniería y Tradeoffs

| Decisión | Alternativa descartada | Por qué se eligió esta opción |
| :--- | :--- | :--- |
| **Polars + Parquet ZSTD (Hive)** | Spark / Warehouse pago | Procesa >1,2 M de filas históricas en `<0,5 s` con compresión >75% y cero bases que administrar en la capa batch. |
| **Hugging Face Datasets (público)** | `actions/cache` (expira a 7 días) o bucket GCS público (cobra *egress*) | Almacenamiento versionado con deduplicación Xet, tráfico público gratuito, Dataset Viewer nativo y consulta directa vía DuckDB `hf://`. |
| **Cron único FMCG en GitHub Actions** | Cloud Run Job + Scheduler con billing | Un repo público tiene minutos ilimitados; la corrida completa (~43k SKUs) termina en ~11 min a **\$0,00 garantizado**. |
| **Quality Gate fail-closed** | Publicación ciega / fallback a demo | Bloquea el push a HF y el deploy a Pages si caen >2 tiendas, el volumen baja >40% o la mediana salta >60%, protegiendo producción. |
| **Aislamiento por tienda + Carry-Forward** | Corrida todo-o-nada | Cada cadena tiene su propio *circuit breaker* (corta tras 3 fallos). Si una cadena cae, conserva su último precio válido (hasta 7 días) marcando frescura. |
| **PWA offline en GitHub Pages (`workflow`)** | Hosting pago o Jekyll legacy | Publicada por GitHub Actions (`build_type: workflow`), funciona offline dentro del supermercado y nunca se pisa al actualizar documentación. |

---

## Qué incluye hoy la Web App / PWA

1. **🔍 Comparador Multi-Súper:** búsqueda instantánea sin acentos, precios de las 6 cadenas lado a lado con mejor precio, `$/kg` y `$/L` (anti-reduflación), brecha de ahorro y link directo al producto.
2. **🛒 Mi Changuito:** lista de compras que calcula **mejor compra en 1 solo súper** vs. **compra partida óptima** y genera el resumen listo para pegar en **WhatsApp**.
3. **⚡ ¿Es Promo o Cazabobos? (+ Comercio de Barrio):** calcula el precio unitario efectivo de promociones argentinas (`2do al 70%`, `3x2`, `4x3`, `% off` + reintegro bancario/billetera) frente al mercado real, y compara compras de almacén/verdulería/carnicería contra supermercados.
4. **⭐ Favoritos y Filtros personales:** seguimiento con badges de variación semanal, exportar/importar favoritos en JSON y exclusiones personales 100% en cliente.
5. **📊 Dashboard BI & Data Quality:** competitividad (*win-rate* e índice vs. mediana), curva de inflación de canasta, mayores subas/bajas, auditoría automática de *caza-bobos*, oportunidades de stockeo y tablero de salud del pipeline Medallion.

---

## Quickstart Local (2 comandos, modo demo offline)

El repositorio incluye un Lakehouse de ejemplo (`data/demo/`, 3 días multi-tienda) para probar el stack completo **sin depender de APIs externas**:

```bash
# 1. Instalar dependencias con uv (Python 3.12+)
uv sync --dev

# 2. Reporte ejecutivo SQL (DuckDB) + Data Quality en terminal
uv run scraper report --demo

# 3. Levantar la Web App + API Swagger local (http://localhost:8001)
uv run scraper serve --demo
```

---

## Comandos principales de operación y datos

```bash
# Verificar conectividad y latencia de las 6 APIs
uv run scraper stores

# Sincronizar los últimos 35 días del Lakehouse real desde Hugging Face (público, sin token)
uv run scraper hf pull --days 35

# Extraer catálogo FMCG completo (6 cadenas) + generar Gold + bundle PWA
uv run scraper extract --stores all --fmcg --pages 0 --export-web

# Validar el Quality Gate fail-closed sobre el último snapshot
uv run scraper quality-gate --min-fresh-stores 4 --min-rows 15000 --max-drop-pct 40

# Reconstruir los 4 marts Gold a partir del Silver histórico local
uv run scraper rebuild-gold --max-days 60

# Publicar partición diaria o backfill completo en Hugging Face (requiere HF_TOKEN)
uv run scraper hf push
uv run scraper hf push --all

# Ejecutar una consulta SQL específica con DuckDB sobre tu Lakehouse local
uv run scraper query sql/03_cazabobos_audit.sql
```

> **Plan B anti-bloqueo de IP:** si un runner cloud recibe bloqueo WAF, `./scripts/refresh_local.sh fmcg` corre el mismo pipeline desde tu red residencial.

---

## Capa Analítica SQL (DuckDB sobre Parquet)

Todas las consultas en [`sql/`](./sql/) corren sin servidor directamente sobre el Lakehouse Parquet:

| Consulta | Técnicas SQL | Pregunta de Negocio |
| :--- | :--- | :--- |
| [`sql/01_basket_inflation.sql`](./sql/01_basket_inflation.sql) | CTEs, `LAG()`, `FIRST_VALUE()` | ¿Cuánto subió la canasta básica día a día por cadena vs. compra partida? |
| [`sql/02_store_competitiveness.sql`](./sql/02_store_competitiveness.sql) | `MEDIAN()`, `LEFT JOIN`, agregación multi-nivel | ¿Qué supermercado gana más veces en EANs compartidos y cuál es su índice vs. mediana (base 100)? |
| [`sql/03_cazabobos_audit.sql`](./sql/03_cazabobos_audit.sql) | `ARG_MIN()`, anti-join cross-store | ¿Qué ofertas publicadas siguen siendo más caras que el precio regular de un competidor? |
| [`sql/04_unit_price_leaders.sql`](./sql/04_unit_price_leaders.sql) | `ROW_NUMBER() OVER (PARTITION BY ...)` | ¿Cuáles son las 3 opciones más baratas por kilo o litro (`$/kg`, `$/L`) en cada rubro? |

---

## Evolución a v3.0 (en progreso)

ChangoRadar está evolucionando hacia un producto multi-usuario y orientado a Humanos + IA manteniendo costo **\$0/mes**:

- **Fase 0 — Cimientos & Frontend moderno:** Lakehouse abierto en HF + cron unificado FMCG (\$0) *(listo)* · migración del frontend a **React 19 + TypeScript + Vite + TanStack (`Router`, `Query`, `Table`, `Virtual`, `AI`) + Tailwind v4 + Tremor Raw + `vite-plugin-pwa`** con catálogo particionado por categoría *(próximo paso)*.
- **Fase 1 — Datos & Modelado:** Entity Resolution (subir match cross-store de 40% a ≥70%), `dbt-duckdb` para Gold y catálogo en **Supabase Postgres** (historia SCD Type 2 + RPCs públicas).
- **Fase 2 — Usuarios y Hogares Múltiples:** Supabase Anonymous Sign-in con upgrade sin fricción a Google/Magic Link, **listas compartidas en tiempo real** para pareja/familia y **Modo Simple** con dictado por voz.
- **Fase 3 — Agente Inteligente Híbrido + MCP:** chat con grounding estricto y confirmación humana (`needsApproval`), alternable entre **Gemini free tier**, **Apple Silicon MLX local** y **WebGPU**, más **servidor MCP remoto** para Claude/ChatGPT/Antigravity.
- **Fase 4 — Inteligencia de Datos:** alertas de precio, *"Mi Inflación"* vs. IPC INDEC, detector histórico de promos infladas, compra en equipo e informe semanal automático.

---

## Tests, CI/CD e Infraestructura

```bash
uv run ruff check src tests scripts
uv run pytest -v
```

- **CI ([`.github/workflows/ci.yml`](./.github/workflows/ci.yml)):** `ruff`, `pytest`, smoke tests DuckDB SQL, `quality-gate --demo`, Dataset Card HF, export PWA y `terraform fmt -check`.
- **Cron Diario + Pages ([`.github/workflows/daily-etl.yml`](./.github/workflows/daily-etl.yml)):** corre a las 06:00 AM ART, sincroniza con Hugging Face, valida el Quality Gate y despliega la PWA en GitHub Pages (`build_type: workflow`).
- **Modo Self-Hosted opcional ([`Dockerfile`](./Dockerfile) y [`terraform/`](./terraform/)):** disponibles como referencia portable de contenedor e IaC.

---

## Documentación Técnica

- [`docs/architecture.md`](./docs/architecture.md) — Arquitectura ETL, resiliencia y modos de despliegue.
- [`docs/data_model.md`](./docs/data_model.md) — Esquemas Bronze, Silver y Gold, reglas de Data Quality y observabilidad.
