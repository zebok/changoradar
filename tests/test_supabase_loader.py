"""Tests del loader idempotente Supabase (preparación de filas, COPY mock, migraciones SQL)."""

from __future__ import annotations

from pathlib import Path

import polars as pl
import pytest

from scraper_precios.cloud.supabase_loader import (
    STAGING_COLUMNS,
    prepare_supabase_snapshot_rows,
    sync_lakehouse_to_supabase,
    sync_partition_to_supabase,
)


def _demo_silver_df() -> pl.DataFrame:
    return pl.DataFrame([
        {
            "store": "carrefour",
            "product_id": "c1",
            "ean_clean": "7790742352602",
            "name": "Leche entera La Serenisima 1 L",
            "brand": "La Serenisima",
            "brand_clean": "la serenisima",
            "category": "Lacteos",
            "price": 1500.0,
            "list_price": 1800.0,
            "verified_discount_pct": 16.7,
            "unit_price_std": 1500.0,
            "unit_measure": "$/L",
            "weight_kg": None,
            "volume_liters": 1.0,
            "pack_units": None,
            "available": True,
            "image_url": "https://img.example/1.jpg",
            "product_url": "https://carrefour.com.ar/leche",
            "scraped_at": "2026-12-09T09:00:00Z",
        },
        # Fila legacy con tienda fuera de alcance ('sepa') que debe filtrarse
        {
            "store": "sepa",
            "product_id": "s1",
            "ean_clean": "7790742352602",
            "name": "Leche SEPA",
            "brand": "La Serenisima",
            "brand_clean": "la serenisima",
            "category": "Lacteos",
            "price": 1400.0,
            "list_price": None,
            "verified_discount_pct": None,
            "unit_price_std": 1400.0,
            "unit_measure": "$/L",
            "weight_kg": None,
            "volume_liters": 1.0,
            "pack_units": None,
            "available": True,
            "image_url": None,
            "product_url": None,
            "scraped_at": "2026-12-09T09:00:00Z",
        },
        # Producto con EAN interno GS1 2x: `ean` comercial debe quedar None
        {
            "store": "coto",
            "product_id": "k9",
            "ean_clean": "2850123456789",
            "name": "Queso Port Salut sin sal x kg",
            "brand": "La Serenisima",
            "brand_clean": "la serenisima",
            "category": "Lacteos",
            "price": 21000.0,
            "list_price": 20000.0,  # list_price <= price debe limpiarse a None
            "verified_discount_pct": 0.0,
            "unit_price_std": 21000.0,
            "unit_measure": "$/kg",
            "weight_kg": 1.0,
            "volume_liters": None,
            "pack_units": None,
            "available": True,
            "image_url": None,
            "product_url": "https://cotodigital.com.ar/queso",
            "scraped_at": "2026-12-09T09:00:00Z",
        },
    ])


def test_prepare_supabase_snapshot_rows_handles_legacy_schema_and_sanitizes():
    df = _demo_silver_df()
    rows, meta = prepare_supabase_snapshot_rows(df)

    # 'sepa' fue filtrado -> quedan 2 filas válidas
    assert len(rows) == 2
    assert meta["stores_fresh"] == 2
    assert all(len(r) == len(STAGING_COLUMNS) for r in rows)

    by_store = {r[12]: r for r in rows}
    assert by_store["carrefour"][0] == "ean:7790742352602"
    assert by_store["carrefour"][1] == "7790742352602"
    assert by_store["carrefour"][6] == "lacteos"  # inferido al faltar macro_category
    assert by_store["carrefour"][15] == 1800.0

    # GS1 2x tiene ean comercial = None y list_price <= price limpiado a None
    assert by_store["coto"][1] is None
    assert by_store["coto"][15] is None
    assert by_store["coto"][16] is None


def test_sync_partition_to_supabase_uses_copy_and_merge_rpc():
    df = _demo_silver_df()
    written_rows: list[tuple] = []
    executed_sql: list[str] = []

    class _FakeCopy:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def write_row(self, row):
            written_rows.append(row)

    class _FakeCursor:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def execute(self, sql, params=None):
            executed_sql.append(sql)

        def copy(self, sql):
            executed_sql.append(sql)
            return _FakeCopy()

        def fetchone(self):
            return ({"dt": "2026-12-09", "rows_loaded": 2, "products_upserted": 2, "scd2_changes_inserted": 2},)

    class _FakeTx:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    class _FakeConn:
        def transaction(self):
            return _FakeTx()

        def cursor(self):
            return _FakeCursor()

    result = sync_partition_to_supabase(_FakeConn(), "2026-12-09", df)
    assert result["rows_loaded"] == 2
    assert len(written_rows) == 2
    assert any("COPY private.stg_daily_prices" in s for s in executed_sql)
    assert any("private.merge_daily_snapshot" in s for s in executed_sql)


def test_sync_lakehouse_to_supabase_dry_run_on_demo():
    summary = sync_lakehouse_to_supabase(Path("data/demo"), "", backfill=True, dry_run=True)
    assert summary["dry_run"] is True
    assert summary["partitions_processed"] >= 1
    assert summary["total_rows_prepared"] > 100


def test_supabase_migrations_exist_and_enforce_rls_and_five_rpcs():
    mig_dir = Path("supabase/migrations")
    sql_files = sorted(mig_dir.glob("*.sql"))
    assert len(sql_files) >= 3

    combined = "\n".join(f.read_text(encoding="utf-8") for f in sql_files)
    assert "ENABLE ROW LEVEL SECURITY" in combined
    assert "catalog.price_history_scd2" in combined
    assert "private.merge_daily_snapshot" in combined
    assert "private.is_household_member" in combined
    assert "public.create_household_with_list" in combined
    assert "public.create_household_invite" in combined
    assert "public.accept_household_invite" in combined
    assert "public.delete_my_account" in combined
    for rpc_name in (
        "public.buscar_productos",
        "public.comparar_producto",
        "public.historial_precio",
        "public.optimizar_lista",
        "public.evaluar_promo",
    ):
        assert rpc_name in combined

    pgtap_catalog = Path("supabase/tests/01_catalog_rls_and_rpcs.sql")
    assert pgtap_catalog.exists()
    assert "SET LOCAL ROLE anon" in pgtap_catalog.read_text(encoding="utf-8")

    pgtap_households = Path("supabase/tests/02_app_households_rls.sql")
    assert pgtap_households.exists()
    assert "delete_my_account" in pgtap_households.read_text(encoding="utf-8")


def test_sync_requires_db_url_when_not_dry_run():
    with pytest.raises(ValueError, match="SUPABASE_DB_URL"):
        sync_lakehouse_to_supabase(Path("data/demo"), "", dry_run=False)
