"""Exportador de snapshots estáticos para la Web App / PWA (GitHub Pages $0).

Transforma el Lakehouse Parquet (Silver + Gold + Quality) en 3 archivos JSON
compactos dentro de `web/data/` para que la app funcione en <10ms en el navegador
sin requerir ningún backend encendido:
- `catalog.json`: catálogo consolidado cross-store con precios y links por súper.
- `analytics.json`: competitividad, inflación de canasta, variaciones, caza-bobos y stockeo.
- `quality.json`: frescura por supermercado y métricas de Data Quality de la última corrida.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import polars as pl
from loguru import logger

from ..analytics.duckdb_runner import run_executive_report
from ..filters import MAX_CROSS_STORE_SPREAD_RATIO, MAX_PRICE_SANITY_ARS, MIN_PRICE_SANITY_ARS
from ..storage.parquet import (
    get_current_date_partition,
    load_active_silver_with_freshness,
    load_all_silver,
)
from .cleaning import infer_macro_category
from .entity_resolution import resolve_entities
from .gold import build_price_changes_mart
from .quality import load_latest_quality_report

CATEGORY_LABELS: dict[str, str] = {
    "almacen": "Almacén",
    "desayuno": "Desayuno y Merienda",
    "bebidas": "Bebidas",
    "lacteos": "Lácteos y Frescos",
    "carnes": "Carnes y Pescados",
    "verduleria": "Frutas y Verduras",
    "congelados": "Congelados",
    "limpieza": "Limpieza",
    "perfumeria": "Perfumería y Farmacia",
    "bebes": "Bebés y Pañales",
    "mascotas": "Mascotas",
    "hogar": "Hogar y Bazar",
    "electro": "Electro y Tecnología",
    "textil": "Textil e Indumentaria",
    "tiempo_libre": "Juguetería, Librería y Aire Libre",
    "otros": "Otros",
}

CATEGORY_ORDER: tuple[str, ...] = (
    "almacen",
    "lacteos",
    "desayuno",
    "bebidas",
    "carnes",
    "verduleria",
    "congelados",
    "limpieza",
    "perfumeria",
    "bebes",
    "mascotas",
    "hogar",
    "electro",
    "textil",
    "tiempo_libre",
    "otros",
)


def _ensure_macro_category(df: pl.DataFrame) -> pl.DataFrame:
    if df.is_empty() or "macro_category" in df.columns:
        return df
    cats = df["category"].to_list() if "category" in df.columns else [None] * len(df)
    names = df["name_clean"].to_list() if "name_clean" in df.columns else [str(n).lower() for n in df["name"].to_list()]
    return df.with_columns(
        pl.Series("macro_category", [infer_macro_category(c, n) for c, n in zip(cats, names, strict=True)])
    )


def _build_compact_catalog(
    active_df: pl.DataFrame,
    store_freshness: dict[str, dict[str, Any]],
    max_items: int = 8000,
    verified_pairs_path: Path | None = None,
) -> dict[str, Any]:
    """Genera un catálogo agrupado por EAN + Entity Resolution v1 ultra compacto."""
    latest_dt = max(
        (info["last_dt"] for info in store_freshness.values() if info.get("last_dt")),
        default=get_current_date_partition(),
    )

    if active_df.is_empty():
        return {
            "meta": {
                "generated_at_utc": datetime.now(UTC).isoformat(),
                "latest_dt": latest_dt,
                "total_items": 0,
                "cross_store_items": 0,
                "stores_freshness": store_freshness,
            },
            "items": [],
        }

    df = _ensure_macro_category(active_df).filter(
        (pl.col("price") >= MIN_PRICE_SANITY_ARS)
        & (pl.col("price") <= MAX_PRICE_SANITY_ARS)
        & pl.col("available").fill_null(True)
    )

    disc_col = "verified_discount_pct" if "verified_discount_pct" in df.columns else "discount_pct"
    if "promo_label" not in df.columns:
        df = df.with_columns(pl.lit(None, dtype=pl.Utf8).alias("promo_label"))

    # Aplicar Entity Resolution v1 (conserva EAN estándar y resuelve GS1 2x / sin EAN)
    df, er_report = resolve_entities(df, verified_pairs_path=verified_pairs_path)
    df = df.with_columns(
        pl.when(pl.col("canonical_group_id").str.starts_with("ean:"))
        .then(pl.col("canonical_group_id").str.strip_prefix("ean:"))
        .when(pl.col("canonical_group_id").str.starts_with("sku:"))
        .then(pl.col("canonical_group_id").str.strip_prefix("sku:"))
        .otherwise(pl.col("canonical_group_id"))
        .alias("_group_key")
    )

    # Deduplicar por (_group_key, store) quedándonos con el menor precio en esa tienda
    df = df.sort("price", descending=False).unique(subset=["_group_key", "store"], keep="first")

    agg = df.group_by("_group_key").agg([
        pl.col("ean_clean").drop_nulls().first().alias("ean"),
        pl.col("er_match_method").first().alias("er_method"),
        pl.col("name").first().alias("name"),
        pl.col("brand_clean").first().alias("brand"),
        pl.col("macro_category").first().alias("cat"),
        pl.col("image_url").drop_nulls().first().alias("img"),
        pl.col("unit_measure").sort_by("price").first().alias("u"),
        pl.col("unit_price_std").sort_by("price").first().alias("up"),
        pl.col("store").n_unique().alias("n"),
        pl.col("price").min().round(2).alias("min"),
        pl.col("price").max().round(2).alias("max"),
        pl.col(disc_col).max().fill_null(0.0).round(1).alias("disc"),
        pl.col("promo_label").is_not_null().any().alias("has_promo"),
        pl.col("store").sort_by("price").first().alias("best"),
        pl.struct([
            "store",
            "price",
            "list_price",
            pl.col(disc_col).alias("disc"),
            "promo_label",
            "unit_price_std",
            "product_url",
        ])
        .sort_by("price")
        .alias("_stores_list"),
    ])

    agg = (
        agg.with_columns(
            (((pl.col("max") - pl.col("min")) / pl.col("min")) * 100.0)
            .round(1)
            .alias("sp")
        )
        .filter(
            (pl.col("n") == 1)
            | (pl.col("max") / pl.col("min") <= MAX_CROSS_STORE_SPREAD_RATIO)
        )
        # Priorizar productos comparables en múltiples tiendas y luego ofertas
        .sort(["n", "sp", "disc"], descending=[True, True, True])
        .head(max_items)
    )

    items: list[dict[str, Any]] = []
    cross_store_count = 0

    for row in agg.to_dicts():
        n_stores = int(row["n"])
        if n_stores >= 2:
            cross_store_count += 1

        stores_map: dict[str, dict[str, Any]] = {}
        for st in row["_stores_list"]:
            st_key = st.get("store")
            if not st_key:
                continue
            price_val = round(float(st["price"]), 2)
            entry: dict[str, Any] = {"p": price_val}
            lp_raw = st.get("list_price")
            disc_raw = st.get("disc")
            if lp_raw is not None and float(lp_raw) > price_val and disc_raw:
                entry["lp"] = round(float(lp_raw), 2)
                entry["d"] = round(float(disc_raw), 1)
            if st.get("promo_label"):
                entry["pl"] = str(st["promo_label"])
            if st.get("unit_price_std") is not None:
                entry["up"] = round(float(st["unit_price_std"]), 2)
            if st.get("product_url"):
                entry["url"] = st["product_url"]
            stores_map[st_key] = entry

        item_obj: dict[str, Any] = {
            "id": row["_group_key"] if str(row["_group_key"]).startswith("er:") else (row["ean"] or row["_group_key"]),
            "name": row["name"],
            "brand": row["brand"] or "",
            "cat": row["cat"] or "otros",
            "u": row["u"] or "$/item",
            "up": round(float(row["up"]), 2) if row.get("up") is not None else round(float(row["min"]), 2),
            "min": round(float(row["min"]), 2),
            "max": round(float(row["max"]), 2),
            "sp": float(row["sp"] or 0.0),
            "disc": float(row["disc"] or 0.0),
            "best": row["best"],
            "n": n_stores,
            "s": stores_map,
        }
        if row.get("er_method") == "entity_resolved":
            item_obj["er"] = True
        if row.get("has_promo"):
            item_obj["hp"] = True
        if row.get("ean"):
            item_obj["ean"] = row["ean"]
        if row.get("img"):
            item_obj["img"] = row["img"]
        items.append(item_obj)

    return {
        "meta": {
            "generated_at_utc": datetime.now(UTC).isoformat(),
            "latest_dt": latest_dt,
            "total_items": len(items),
            "cross_store_items": cross_store_count,
            "stores_freshness": store_freshness,
            "entity_resolution": er_report.to_dict(),
        },
        "items": items,
    }


def _build_analytics_payload(
    base_dir: Path,
    active_df: pl.DataFrame,
    all_silver_df: pl.DataFrame,
) -> dict[str, Any]:
    """Genera el bundle JSON para el Dashboard BI usando las vistas DuckDB + Gold."""
    sql_results = run_executive_report(base_dir)
    competitiveness = sql_results.get("02_store_competitiveness", [])
    basket_history = sql_results.get("01_basket_inflation", [])
    cazabobos_examples = sql_results.get("03_cazabobos_audit", [])[:15]
    unit_leaders = sql_results.get("04_unit_price_leaders", [])[:24]

    # Variaciones semanales / históricas
    changes_df = build_price_changes_mart(all_silver_df)
    top_increases: list[dict[str, Any]] = []
    top_drops: list[dict[str, Any]] = []
    avg_inflation = 0.0
    tracked_count = 0
    start_date = None
    end_date = None
    product_trends: dict[str, dict[str, Any]] = {}

    if not changes_df.is_empty():
        tracked_count = len(changes_df)
        avg_inflation = round(float(changes_df.select(pl.col("change_pct").mean()).item() or 0.0), 2)
        start_date = str(changes_df["start_date"][0])
        end_date = str(changes_df["end_date"][0])

        top_increases = (
            changes_df.filter(pl.col("change_pct") > 0)
            .sort("change_pct", descending=True)
            .head(12)
            .to_dicts()
        )
        top_drops = (
            changes_df.filter(pl.col("change_pct") < 0)
            .sort("change_pct", descending=False)
            .head(12)
            .to_dicts()
        )

        # Mapa rápido de tendencia por EAN para badges en Favoritos (modo estático)
        if not active_df.is_empty() and "ean_clean" in active_df.columns:
            ean_map = (
                active_df.filter(pl.col("ean_clean").is_not_null())
                .select(["store", "product_id", "ean_clean"])
                .unique(subset=["store", "product_id"])
            )
            with_ean = changes_df.join(ean_map, on=["store", "product_id"], how="inner")
            if not with_ean.is_empty():
                ean_trends = with_ean.group_by("ean_clean").agg(
                    pl.col("change_pct").mean().round(1).alias("pct")
                )
                for r in ean_trends.to_dicts():
                    pct = float(r["pct"])
                    direction = "subio" if pct > 1.0 else "bajo" if pct < -1.0 else "estable"
                    product_trends[str(r["ean_clean"])] = {"dir": direction, "pct": pct}

    # Stockeo no perecedero (>= 20% descuento verificado)
    stockup_deals: list[dict[str, Any]] = []
    category_breakdown: list[dict[str, Any]] = []
    if not active_df.is_empty():
        df_cat = _ensure_macro_category(active_df)
        disc_col = "verified_discount_pct" if "verified_discount_pct" in df_cat.columns else "discount_pct"

        stock_df = (
            df_cat.filter(
                pl.col("macro_category").is_in(["almacen", "limpieza", "perfumeria", "bebidas", "desayuno"])
                & pl.col(disc_col).is_not_null()
                & (pl.col(disc_col) >= 15.0)
            )
            .sort(disc_col, descending=True)
            .head(24)
            .select(["store", "name", "brand", "macro_category", "price", "list_price", disc_col, "unit_price_std", "unit_measure", "product_url"])
        )
        stockup_deals = [
            {
                "store": r["store"],
                "name": r["name"],
                "brand": r.get("brand") or "",
                "cat": r["macro_category"],
                "price": round(float(r["price"]), 2),
                "list_price": round(float(r["list_price"]), 2) if r.get("list_price") else None,
                "discount_pct": round(float(r[disc_col]), 1),
                "unit_price_std": round(float(r["unit_price_std"]), 2) if r.get("unit_price_std") else None,
                "unit_measure": r.get("unit_measure") or "$/item",
                "product_url": r.get("product_url"),
            }
            for r in stock_df.to_dicts()
        ]

        cat_df = (
            df_cat.group_by("macro_category")
            .agg([
                pl.len().alias("products_count"),
                pl.col("price").median().round(2).alias("median_price"),
                (pl.col(disc_col).is_not_null() & (pl.col(disc_col) >= 15.0)).sum().alias("deals_count"),
            ])
            .sort("products_count", descending=True)
        )
        category_breakdown = cat_df.to_dicts()

    return {
        "generated_at_utc": datetime.now(UTC).isoformat(),
        "competitiveness": competitiveness,
        "basket_history": basket_history,
        "weekly_trends": {
            "start_date": start_date,
            "end_date": end_date,
            "basket_weekly_inflation_pct": avg_inflation,
            "tracked_products_count": tracked_count,
            "top_increases": top_increases,
            "top_drops": top_drops,
        },
        "cazabobos_examples": cazabobos_examples,
        "unit_price_leaders": unit_leaders,
        "stockup_deals": stockup_deals,
        "category_breakdown": category_breakdown,
        "product_trends": product_trends,
    }


def _build_partitioned_catalog(
    full_catalog: dict[str, Any],
    *,
    featured_limit: int = 80,
) -> tuple[dict[str, Any], dict[str, dict[str, Any]], dict[str, Any]]:
    """Particiona el catálogo completo por macro-categoría + índice compacto de búsqueda.

    Reduce la descarga inicial en 4G de >6 MB a ~80 KB (`catalog-index.json`)
    permitiendo cargar rubros bajo demanda (`categories/<slug>.json`) y buscar
    sobre el 100% del catálogo con `search-index.json`.
    """
    meta = dict(full_catalog.get("meta", {}))
    all_items: list[dict[str, Any]] = list(full_catalog.get("items", []))
    latest_dt = meta.get("latest_dt") or get_current_date_partition()

    by_cat: dict[str, list[dict[str, Any]]] = {}
    search_items: list[dict[str, Any]] = []

    for item in all_items:
        cat_slug = str(item.get("cat") or "otros").strip().lower() or "otros"
        by_cat.setdefault(cat_slug, []).append(item)

        compact_prices = {
            st_key: st_val["p"]
            for st_key, st_val in (item.get("s") or {}).items()
            if isinstance(st_val, dict) and "p" in st_val
        }
        search_entry: dict[str, Any] = {
            "id": item["id"],
            "name": item["name"],
            "brand": item.get("brand") or "",
            "cat": cat_slug,
            "u": item.get("u") or "$/item",
            "up": item.get("up"),
            "min": item["min"],
            "max": item["max"],
            "sp": item.get("sp", 0.0),
            "disc": item.get("disc", 0.0),
            "best": item["best"],
            "n": item["n"],
            "s": compact_prices,
        }
        if item.get("hp"):
            search_entry["hp"] = True
        if item.get("ean"):
            search_entry["ean"] = item["ean"]
        search_items.append(search_entry)

    ordered_slugs = [s for s in CATEGORY_ORDER if s in by_cat] + sorted(
        s for s in by_cat if s not in CATEGORY_ORDER
    )

    category_payloads: dict[str, dict[str, Any]] = {}
    categories_meta: list[dict[str, Any]] = []
    for slug in ordered_slugs:
        cat_items = by_cat[slug]
        label = CATEGORY_LABELS.get(slug, slug.title())
        payload = {
            "slug": slug,
            "label": label,
            "latest_dt": latest_dt,
            "count": len(cat_items),
            "items": cat_items,
        }
        category_payloads[slug] = payload
        cross_count = sum(1 for it in cat_items if int(it.get("n", 0)) >= 2)
        deals_count = sum(1 for it in cat_items if float(it.get("disc", 0.0)) > 0 or it.get("hp"))
        categories_meta.append(
            {
                "slug": slug,
                "label": label,
                "count": len(cat_items),
                "cross_store_count": cross_count,
                "deals_count": deals_count,
                "file": f"categories/{slug}.json",
            }
        )

    # Destacados iniciales: priorizar ítems comparables con imagen y mayor brecha/descuento
    featured_pool = [it for it in all_items if int(it.get("n", 0)) >= 2] or all_items
    featured_items = featured_pool[:featured_limit]

    index_payload: dict[str, Any] = {
        "schema_version": 2,
        "meta": meta,
        "categories": categories_meta,
        "featured": featured_items,
    }
    search_index_payload: dict[str, Any] = {
        "schema_version": 2,
        "latest_dt": latest_dt,
        "total_items": len(search_items),
        "items": search_items,
    }
    return index_payload, category_payloads, search_index_payload


def export_web_bundle(
    base_dir: Path,
    web_dir: Path,
    *,
    max_items: int = 8000,
    partitioned_max_items: int = 150_000,
    include_legacy_catalog: bool = True,
) -> dict[str, Path]:
    """Exporta el bundle estático completo en `{web_dir}/data/` (particionado v2 + compatibilidad)."""
    data_out = web_dir / "data"
    categories_out = data_out / "categories"
    categories_out.mkdir(parents=True, exist_ok=True)

    active_df, store_freshness = load_active_silver_with_freshness(base_dir, max_days=7)
    all_silver_df = load_all_silver(base_dir, max_days=30)

    verified_pairs_path = base_dir / "entity_resolution" / "verified_pairs.json"
    full_catalog_payload = _build_compact_catalog(
        active_df,
        store_freshness,
        max_items=max(max_items, partitioned_max_items),
        verified_pairs_path=verified_pairs_path if verified_pairs_path.exists() else None,
    )
    index_payload, category_payloads, search_index_payload = _build_partitioned_catalog(
        full_catalog_payload
    )

    analytics_payload = _build_analytics_payload(base_dir, active_df, all_silver_df)
    quality_payload = load_latest_quality_report(base_dir)

    # Adjuntar histórico de corridas si existe
    history_path = base_dir / "metrics" / "run_history.parquet"
    if history_path.exists():
        try:
            hist_df = pl.read_parquet(history_path).tail(30)
            quality_payload["run_history"] = hist_df.to_dicts()
        except Exception:
            quality_payload["run_history"] = []
    else:
        quality_payload.setdefault("run_history", [])

    # Limpiar archivos de categoría obsoletos antes de escribir los vigentes
    for old_file in categories_out.glob("*.json"):
        if old_file.stem not in category_payloads:
            old_file.unlink(missing_ok=True)

    exported: dict[str, Path] = {}

    # Escribir particiones por categoría y registrar tamaño exacto en KB dentro del índice
    cat_sizes: dict[str, float] = {}
    for slug, cat_payload in category_payloads.items():
        cat_path = categories_out / f"{slug}.json"
        cat_path.write_text(
            json.dumps(cat_payload, ensure_ascii=False, separators=(",", ":"), default=str),
            encoding="utf-8",
        )
        cat_sizes[slug] = round(cat_path.stat().st_size / 1024, 1)
        exported[f"categories/{slug}"] = cat_path

    for cat_meta in index_payload["categories"]:
        cat_meta["size_kb"] = cat_sizes.get(cat_meta["slug"], 0.0)

    catalog_index_path = data_out / "catalog-index.json"
    search_index_path = data_out / "search-index.json"
    analytics_path = data_out / "analytics.json"
    quality_path = data_out / "quality.json"

    catalog_index_path.write_text(
        json.dumps(index_payload, ensure_ascii=False, separators=(",", ":"), default=str),
        encoding="utf-8",
    )
    search_index_path.write_text(
        json.dumps(search_index_payload, ensure_ascii=False, separators=(",", ":"), default=str),
        encoding="utf-8",
    )
    analytics_path.write_text(
        json.dumps(analytics_payload, ensure_ascii=False, separators=(",", ":"), default=str),
        encoding="utf-8",
    )
    quality_path.write_text(
        json.dumps(quality_payload, ensure_ascii=False, indent=2, default=str),
        encoding="utf-8",
    )

    exported["catalog-index"] = catalog_index_path
    exported["search-index"] = search_index_path
    exported["analytics"] = analytics_path
    exported["quality"] = quality_path

    if include_legacy_catalog:
        legacy_items = full_catalog_payload["items"][:max_items]
        legacy_payload = {
            "meta": {
                **full_catalog_payload["meta"],
                "total_items": len(legacy_items),
                "cross_store_items": sum(1 for it in legacy_items if int(it.get("n", 0)) >= 2),
            },
            "items": legacy_items,
        }
        catalog_path = data_out / "catalog.json"
        catalog_path.write_text(
            json.dumps(legacy_payload, ensure_ascii=False, separators=(",", ":"), default=str),
            encoding="utf-8",
        )
        exported["catalog"] = catalog_path

    logger.success(
        "[Export Web] Bundle v2 generado en {} ({} productos en {} categorías, {:.1f} KB catalog-index.json)",
        data_out,
        index_payload["meta"]["total_items"],
        len(category_payloads),
        catalog_index_path.stat().st_size / 1024,
    )
    return exported
