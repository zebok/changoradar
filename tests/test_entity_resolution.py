"""Tests de Entity Resolution v1 (GS1 2x, guardas, MLX mock) y regexes de peso."""

from __future__ import annotations

import json
from pathlib import Path

import httpx
import polars as pl
import pytest

from scraper_precios.models import ProductRecord
from scraper_precios.pipeline.cleaning import clean_and_enrich_products, records_to_dataframe
from scraper_precios.pipeline.cross_store import match_products_cross_store
from scraper_precios.pipeline.entity_resolution import (
    adjudicate_pairs_with_mlx,
    export_eval_benchmark,
    is_instore_ean,
    resolve_entities,
)


def _sample_df(rows: list[dict]) -> pl.DataFrame:
    defaults = {
        "brand_clean": "",
        "macro_category": "lacteos",
        "weight_kg": None,
        "volume_liters": None,
        "pack_units": None,
        "available": True,
    }
    normalized = [{**defaults, **r} for r in rows]
    return pl.DataFrame(normalized)


def test_is_instore_ean_detects_gs1_prefix_2():
    assert is_instore_ean("2854120000001") is True
    assert is_instore_ean("2000123456789") is True
    assert is_instore_ean("") is True
    assert is_instore_ean(None) is True
    assert is_instore_ean("7790742352602") is False
    assert is_instore_ean("7622201740123") is False


def test_cleaning_extracts_grs_grm_and_per_kg():
    raw = records_to_dataframe([
        ProductRecord(
            store="carrefour", product_id="1", sku_id="1", name="Avena en sobre 59 grs",
            brand="Menu Box", category="Almacen", price=2100.0,
        ),
        ProductRecord(
            store="carrefour", product_id="2", sku_id="2", name="Queso rallado 120 grms",
            brand="La Serenisima", category="Lacteos", price=3200.0,
        ),
        ProductRecord(
            store="coto", product_id="3", sku_id="3", name="Queso Port Salut La Serenisima x kg",
            brand="La Serenisima", category="Lacteos", price=20800.0,
        ),
        ProductRecord(
            store="coto", product_id="4", sku_id="4", name="Repollo blanco por kg.",
            brand=None, category="Verduleria", price=1999.0,
        ),
    ])
    cleaned = clean_and_enrich_products(raw).sort("product_id")
    weights = cleaned["weight_kg"].to_list()
    assert weights[0] == pytest.approx(0.059)
    assert weights[1] == pytest.approx(0.12)
    assert weights[2] == pytest.approx(1.0)
    assert weights[3] == pytest.approx(1.0)
    assert cleaned["unit_measure"].to_list() == ["$/kg", "$/kg", "$/kg", "$/kg"]


def test_resolve_entities_matches_gs1_2x_fresh_cheeses():
    df = _sample_df([
        {
            "store": "carrefour",
            "product_id": "c1",
            "ean_clean": "2850123456789",
            "name": "Queso Port Salut La Serenísima sin lactosa x kg",
            "brand": "La Serenísima",
            "brand_clean": "la serenisima",
            "price": 20839.0,
        },
        {
            "store": "jumbo",
            "product_id": "j1",
            "ean_clean": "2910987654321",
            "name": "Queso Port Salut Sin Lactosa Paquete X Kg La Serenisima",
            "brand": "La Serenisima",
            "brand_clean": "la serenisima",
            "price": 22190.0,
        },
    ])
    resolved, report = resolve_entities(df)
    assert report.instore_ean_rows == 2
    assert report.new_matches_found == 1
    assert report.resolved_cross_store_groups == 1
    assert resolved["canonical_group_id"].n_unique() == 1
    assert resolved["er_match_method"].to_list() == ["entity_resolved", "entity_resolved"]

    matched = match_products_cross_store(resolved)
    assert len(matched) == 1
    assert matched["cheapest_store"][0] == "carrefour"


def test_private_label_guard_blocks_cross_chain_matches():
    df = _sample_df([
        {
            "store": "carrefour",
            "product_id": "c1",
            "ean_clean": None,
            "name": "Leche entera Carrefour Classic 1 L",
            "brand": "Carrefour Classic",
            "brand_clean": "carrefour classic",
            "price": 1300.0,
        },
        {
            "store": "dia",
            "product_id": "d1",
            "ean_clean": None,
            "name": "Leche entera Dia 1 L",
            "brand": "Dia",
            "brand_clean": "dia",
            "price": 1290.0,
        },
    ])
    resolved, report = resolve_entities(df)
    assert report.new_matches_found == 0
    assert resolved["canonical_group_id"].n_unique() == 2


def test_variant_guards_block_talle_fps_flavor_and_diet_conflicts():
    df = _sample_df([
        # Talle L vs M
        {
            "store": "carrefour",
            "product_id": "p1",
            "ean_clean": None,
            "name": "Pañales Pampers Confort Sec Talle XG x 40 u",
            "brand": "Pampers",
            "brand_clean": "pampers",
            "macro_category": "bebes",
            "price": 18500.0,
        },
        {
            "store": "jumbo",
            "product_id": "p2",
            "ean_clean": None,
            "name": "Pañales Pampers Confort Sec Talle G x 40 u",
            "brand": "Pampers",
            "brand_clean": "pampers",
            "macro_category": "bebes",
            "price": 18400.0,
        },
        # FPS 70 vs FPS 50
        {
            "store": "carrefour",
            "product_id": "s1",
            "ean_clean": None,
            "name": "Protector solar Nivea Sun Hydrate FPS 70 200 ml",
            "brand": "Nivea",
            "brand_clean": "nivea",
            "macro_category": "perfumeria",
            "price": 24000.0,
        },
        {
            "store": "dia",
            "product_id": "s2",
            "ean_clean": None,
            "name": "Protector solar Nivea Sun Hydrate FPS 50 200 ml",
            "brand": "Nivea",
            "brand_clean": "nivea",
            "macro_category": "perfumeria",
            "price": 22000.0,
        },
        # Vainilla vs Vainilla con Cacao
        {
            "store": "carrefour",
            "product_id": "d1",
            "ean_clean": None,
            "name": "Dulce de batata vainilla Esnaola x kg",
            "brand": "Esnaola",
            "brand_clean": "esnaola",
            "price": 4700.0,
        },
        {
            "store": "jumbo",
            "product_id": "d2",
            "ean_clean": None,
            "name": "Dulce de batata vainilla con cacao Esnaola x kg",
            "brand": "Esnaola",
            "brand_clean": "esnaola",
            "price": 4900.0,
        },
    ])
    resolved, report = resolve_entities(df)
    assert report.new_matches_found == 0
    assert resolved["canonical_group_id"].n_unique() == 6


def test_verified_pairs_cache_and_mlx_adjudication(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    df = _sample_df([
        {
            "store": "carrefour",
            "product_id": "q1",
            "ean_clean": "2850000000001",
            "name": "Queso parmesano La Serenísima fraccionado x kg",
            "brand": "La Serenísima",
            "brand_clean": "la serenisima",
            "price": 63590.0,
        },
        {
            "store": "jumbo",
            "product_id": "q2",
            "ean_clean": "2910000000002",
            "name": "Queso Parmesano x 1 Kg La Serenisima",
            "brand": "La Serenisima",
            "brand_clean": "la serenisima",
            "price": 63590.0,
        },
    ])

    _, report = resolve_entities(df)
    assert report.ambiguous_pairs_count == 1

    # Exportar CSV de auditoría
    csv_path = export_eval_benchmark(report, tmp_path / "eval.csv")
    assert csv_path.exists()
    assert "Queso parmesano" in csv_path.read_text(encoding="utf-8")

    # Mockear llamada a mlx_lm.server OpenAI-compatible
    def _mock_post(self, url, **kwargs):
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": '{"same_product": true, "reason": "mismo queso parmesano 1kg"}'
                        }
                    }
                ]
            },
            request=httpx.Request("POST", url),
        )

    monkeypatch.setattr(httpx.Client, "post", _mock_post)
    verified_path = tmp_path / "verified_pairs.json"
    summary = adjudicate_pairs_with_mlx(report.ambiguous_pairs, verified_path)
    assert summary["evaluated_now"] == 1
    assert summary["matched_now"] == 1
    saved = json.loads(verified_path.read_text(encoding="utf-8"))
    assert len(saved) == 1

    # Re-ejecutar Entity Resolution usando el cache verificado
    resolved2, report2 = resolve_entities(df, verified_pairs_path=verified_path)
    assert report2.new_matches_found == 1
    assert report2.ambiguous_pairs_count == 0
    assert resolved2["canonical_group_id"].n_unique() == 1
