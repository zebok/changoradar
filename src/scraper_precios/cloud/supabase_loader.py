"""Loader idempotente del Lakehouse Parquet hacia Supabase Postgres (Catalog + SCD Type 2).

Utiliza `COPY ... FROM STDIN` (`psycopg` v3) hacia `private.stg_daily_prices` y ejecuta
`private.merge_daily_snapshot(dt, meta)` dentro de una única transacción atómica:
- Upsert de `catalog.products` (con Entity Resolution v1 y FTS/trigram en español).
- Upsert de `catalog.store_prices_current` (sin pisar fechas más recientes).
- Merge SCD Type 2 en `catalog.price_history_scd2` (solo inserta cambios reales).
- Registro de observabilidad en `metrics.etl_runs`.
"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any

import polars as pl
from loguru import logger

from ..filters import MAX_PRICE_SANITY_ARS, MIN_PRICE_SANITY_ARS
from ..pipeline.cleaning import infer_macro_category
from ..pipeline.entity_resolution import is_instore_ean, resolve_entities
from ..storage.parquet import list_silver_partitions

CANONICAL_STORES: frozenset[str] = frozenset({"carrefour", "coto", "dia", "disco", "jumbo", "vea"})

STAGING_COLUMNS: tuple[str, ...] = (
    "product_key",
    "ean",
    "canonical_group_id",
    "er_match_method",
    "name",
    "brand",
    "macro_category",
    "unit_measure",
    "weight_kg",
    "volume_liters",
    "pack_units",
    "image_url",
    "store",
    "store_product_id",
    "price",
    "list_price",
    "verified_discount_pct",
    "promo_label",
    "unit_price_std",
    "available",
    "product_url",
    "scraped_at",
)


def _clean_opt_str(val: Any, max_len: int | None = None) -> str | None:
    if val is None:
        return None
    s = str(val).replace("\x00", "").strip()
    if not s:
        return None
    return s[:max_len] if max_len else s


def _clean_opt_float(val: Any, decimals: int = 2) -> float | None:
    if val is None:
        return None
    try:
        f = float(val)
        if f != f:  # NaN
            return None
        return round(f, decimals)
    except (TypeError, ValueError):
        return None


def _clean_opt_int(val: Any) -> int | None:
    if val is None:
        return None
    try:
        return int(val)
    except (TypeError, ValueError):
        return None


def _clean_opt_ts(val: Any) -> datetime | str | None:
    if val is None:
        return None
    if isinstance(val, datetime):
        return val
    s = str(val).strip()
    return s or None


def prepare_supabase_snapshot_rows(
    df: pl.DataFrame,
    *,
    verified_pairs_path: Path | None = None,
) -> tuple[list[tuple[Any, ...]], dict[str, Any]]:
    """Normaliza un snapshot Silver diario en tuplas listas para `COPY private.stg_daily_prices`."""
    if df.is_empty():
        return [], {"rows_prepared": 0, "stores_fresh": 0, "er_match_rate_pct": 0.0}

    working = df.with_columns(pl.col("store").cast(pl.Utf8).str.strip_chars().str.to_lowercase()).filter(
        pl.col("store").is_in(list(CANONICAL_STORES))
        & pl.col("price").is_not_null()
        & (pl.col("price") >= MIN_PRICE_SANITY_ARS)
        & (pl.col("price") <= MAX_PRICE_SANITY_ARS)
        & pl.col("product_id").is_not_null()
        & pl.col("name").is_not_null()
    )
    if working.is_empty():
        return [], {"rows_prepared": 0, "stores_fresh": 0, "er_match_rate_pct": 0.0}

    if "macro_category" not in working.columns:
        cats = working["category"].to_list() if "category" in working.columns else [None] * len(working)
        names = (
            working["name_clean"].to_list()
            if "name_clean" in working.columns
            else [str(n).lower() for n in working["name"].to_list()]
        )
        working = working.with_columns(
            pl.Series("macro_category", [infer_macro_category(c, n) for c, n in zip(cats, names, strict=True)])
        )
    if "promo_label" not in working.columns:
        working = working.with_columns(pl.lit(None, dtype=pl.Utf8).alias("promo_label"))
    if "available" not in working.columns:
        working = working.with_columns(pl.lit(True).alias("available"))

    resolved, er_report = resolve_entities(working, verified_pairs_path=verified_pairs_path)
    resolved = resolved.sort("price", descending=False).unique(
        subset=["canonical_group_id", "store"], keep="first"
    )

    disc_col = "verified_discount_pct" if "verified_discount_pct" in resolved.columns else "discount_pct"
    rows: list[tuple[Any, ...]] = []
    stores_seen: set[str] = set()

    for r in resolved.to_dicts():
        cid = str(r["canonical_group_id"]).strip()
        store = str(r["store"]).strip().lower()
        stores_seen.add(store)

        ean_raw = _clean_opt_str(r.get("ean_clean") or r.get("ean"), 32)
        ean_commercial = ean_raw if (ean_raw and not is_instore_ean(ean_raw)) else None

        price = _clean_opt_float(r.get("price"), 2)
        if price is None:
            continue

        list_price = _clean_opt_float(r.get("list_price"), 2)
        if list_price is not None and list_price <= price:
            list_price = None

        disc_val = _clean_opt_float(r.get(disc_col), 2)
        if disc_val is not None and (disc_val <= 0 or disc_val > 95):
            disc_val = None

        rows.append((
            cid,
            ean_commercial,
            cid,
            str(r.get("er_match_method") or "ean_exact"),
            _clean_opt_str(r.get("name"), 300) or "Sin nombre",
            _clean_opt_str(r.get("brand_clean") or r.get("brand"), 120) or "",
            _clean_opt_str(r.get("macro_category"), 40) or "otros",
            _clean_opt_str(r.get("unit_measure"), 20) or "$/item",
            _clean_opt_float(r.get("weight_kg"), 4),
            _clean_opt_float(r.get("volume_liters"), 4),
            _clean_opt_int(r.get("pack_units")),
            _clean_opt_str(r.get("image_url"), 500),
            store,
            _clean_opt_str(r.get("product_id"), 120) or cid,
            price,
            list_price,
            disc_val,
            _clean_opt_str(r.get("promo_label"), 160),
            _clean_opt_float(r.get("unit_price_std"), 2),
            bool(r.get("available", True)),
            _clean_opt_str(r.get("product_url"), 500),
            _clean_opt_ts(r.get("scraped_at")),
        ))

    meta = {
        "rows_prepared": len(rows),
        "stores_fresh": len(stores_seen),
        "er_match_rate_pct": er_report.resolved_match_rate_pct,
        "er_new_matches": er_report.new_matches_found,
        "quality_gate_passed": True,
    }
    return rows, meta


def _import_psycopg() -> Any:
    try:
        import psycopg
    except ImportError as exc:
        raise RuntimeError(
            "Falta el extra `supabase` (`psycopg[binary]`). Instalalo con: uv sync --extra supabase"
        ) from exc
    return psycopg


def apply_supabase_migrations(db_url: str, migrations_dir: Path = Path("supabase/migrations")) -> list[str]:
    """Aplica las migraciones SQL de `supabase/migrations/` en orden lexicográfico."""
    if not db_url:
        raise ValueError("Debés configurar SUPABASE_DB_URL en .env o pasar --db-url.")
    sql_files = sorted(migrations_dir.glob("*.sql"))
    if not sql_files:
        raise FileNotFoundError(f"No se encontraron archivos .sql en {migrations_dir}")

    psycopg = _import_psycopg()
    applied: list[str] = []
    with psycopg.connect(db_url, autocommit=True) as conn:
        for sql_file in sql_files:
            sql_text = sql_file.read_text(encoding="utf-8")
            with conn.cursor() as cur:
                cur.execute(sql_text)
            applied.append(sql_file.name)
            logger.success("[Supabase Migrate] Aplicada migración {}", sql_file.name)
    return applied


def sync_partition_to_supabase(
    conn: Any,
    dt: str,
    df: pl.DataFrame,
    *,
    verified_pairs_path: Path | None = None,
) -> dict[str, Any]:
    """Carga un snapshot Silver diario vía COPY + `private.merge_daily_snapshot` en una transacción."""
    rows, meta = prepare_supabase_snapshot_rows(df, verified_pairs_path=verified_pairs_path)
    if not rows:
        return {"dt": dt, "rows_loaded": 0, "skipped": True}

    cols_sql = ", ".join(STAGING_COLUMNS)
    with conn.transaction():
        with conn.cursor() as cur:
            cur.execute("SET LOCAL statement_timeout = '10min'")
            cur.execute("TRUNCATE TABLE private.stg_daily_prices")
            with cur.copy(f"COPY private.stg_daily_prices ({cols_sql}) FROM STDIN") as copy:
                for row in rows:
                    copy.write_row(row)
            cur.execute(
                "SELECT private.merge_daily_snapshot(%s::date, %s::jsonb)",
                (dt, json.dumps(meta)),
            )
            result_row = cur.fetchone()

    payload = result_row[0] if result_row else {}
    if isinstance(payload, str):
        payload = json.loads(payload)
    return dict(payload) if isinstance(payload, dict) else {"dt": dt, "rows_loaded": len(rows)}


def sync_lakehouse_to_supabase(
    data_dir: Path,
    db_url: str,
    *,
    dt: str | None = None,
    backfill: bool = False,
    max_days: int | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Sincroniza la última partición o hace backfill cronológico completo (SCD Type 2) hacia Supabase."""
    partitions = list_silver_partitions(data_dir)
    if not partitions:
        raise FileNotFoundError(f"No hay particiones Silver en {data_dir / 'silver'}")

    if backfill:
        selected = partitions[-max_days:] if max_days and max_days > 0 else partitions
    elif dt:
        selected = [(d, p) for d, p in partitions if d == dt]
        if not selected:
            raise FileNotFoundError(f"No existe la partición Silver dt={dt} en {data_dir / 'silver'}")
    else:
        selected = [partitions[-1]]

    verified_path = data_dir / "entity_resolution" / "verified_pairs.json"
    verified_arg = verified_path if verified_path.exists() else None

    if dry_run:
        results: list[dict[str, Any]] = []
        for part_dt, part_path in selected:
            df = pl.read_parquet(part_path)
            rows, meta = prepare_supabase_snapshot_rows(df, verified_pairs_path=verified_arg)
            results.append({"dt": part_dt, "rows_prepared": len(rows), **meta})
        return {
            "dry_run": True,
            "mode": "backfill" if backfill else "daily",
            "partitions_processed": len(results),
            "total_rows_prepared": sum(r["rows_prepared"] for r in results),
            "results": results,
        }

    if not db_url:
        raise ValueError("Debés configurar SUPABASE_DB_URL en .env o pasar --db-url.")

    psycopg = _import_psycopg()
    results = []
    with psycopg.connect(db_url) as conn:
        for part_dt, part_path in selected:
            df = pl.read_parquet(part_path)
            res = sync_partition_to_supabase(conn, part_dt, df, verified_pairs_path=verified_arg)
            results.append(res)
            logger.info(
                "[Supabase Sync] dt={} → rows={}, products={}, scd2_changes={}",
                part_dt,
                res.get("rows_loaded", 0),
                res.get("products_upserted", 0),
                res.get("scd2_changes_inserted", 0),
            )

    return {
        "dry_run": False,
        "mode": "backfill" if backfill else "daily",
        "partitions_processed": len(results),
        "total_rows_loaded": sum(int(r.get("rows_loaded", 0)) for r in results),
        "total_scd2_changes": sum(int(r.get("scd2_changes_inserted", 0)) for r in results),
        "results": results,
    }
