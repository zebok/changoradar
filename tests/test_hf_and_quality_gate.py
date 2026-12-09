"""Tests unitarios para sincronización Hugging Face Lakehouse y Quality Gate fail-closed."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import polars as pl
import pytest

from scraper_precios.cli import main as cli_main
from scraper_precios.cloud.hf import (
    build_dataset_card,
    ping_healthcheck,
    pull_lakehouse_from_hf,
    push_lakehouse_to_hf,
)
from scraper_precios.pipeline.quality import evaluate_quality_gate


def _write_silver_partition(
    base_dir: Path,
    dt: str,
    stores: list[str],
    rows_per_store: int = 10,
    base_price: float = 1000.0,
) -> Path:
    rows: list[dict[str, Any]] = []
    for s in stores:
        for idx in range(rows_per_store):
            rows.append(
                {
                    "store": s,
                    "product_id": f"{s}-{idx}",
                    "ean_clean": f"779000000{idx:04d}",
                    "name": f"Producto {idx}",
                    "price": base_price + idx * 10.0,
                    "available": True,
                    "dt": dt,
                }
            )
    target = base_dir / "silver" / f"dt={dt}"
    target.mkdir(parents=True, exist_ok=True)
    path = target / "products.parquet"
    pl.DataFrame(rows).write_parquet(path, compression="zstd")
    return path


class _FakeHfApi:
    """Fake de HfApi para testear pull/push sin red."""

    def __init__(self, remote_files: list[str] | None = None) -> None:
        self.remote_files = list(remote_files or [])
        self.created_repos: list[dict[str, Any]] = []
        self.uploads: list[dict[str, Any]] = []

    def create_repo(self, **kwargs: Any) -> str:
        self.created_repos.append(kwargs)
        return f"https://huggingface.co/datasets/{kwargs['repo_id']}"

    def list_repo_files(self, **kwargs: Any) -> list[str]:
        return list(self.remote_files)

    def upload_folder(self, **kwargs: Any) -> dict[str, Any]:
        self.uploads.append(kwargs)
        return {"ok": True}


# ──────────────────────────────────────────────────────────────
#  Tests de Quality Gate fail-closed
# ──────────────────────────────────────────────────────────────
def test_quality_gate_passes_on_healthy_lakehouse(tmp_path: Path) -> None:
    stores = ["carrefour", "coto", "dia", "disco", "jumbo", "vea"]
    _write_silver_partition(tmp_path, "2026-12-08", stores, rows_per_store=20, base_price=2000.0)
    _write_silver_partition(tmp_path, "2026-12-09", stores, rows_per_store=20, base_price=2050.0)

    res = evaluate_quality_gate(
        tmp_path,
        min_fresh_stores=4,
        min_active_rows=100,
        max_row_drop_pct=40.0,
        max_median_price_jump_pct=60.0,
    )
    assert res.passed is True
    assert res.dt == "2026-12-09"
    assert all(c.passed for c in res.checks)


def test_quality_gate_fails_when_too_few_fresh_stores(tmp_path: Path) -> None:
    all_stores = ["carrefour", "coto", "dia", "disco", "jumbo", "vea"]
    _write_silver_partition(tmp_path, "2026-12-08", all_stores, rows_per_store=30, base_price=2000.0)
    # Hoy solo respondieron 2 tiendas (4 caídas por WAF)
    _write_silver_partition(tmp_path, "2026-12-09", ["carrefour", "coto"], rows_per_store=30, base_price=2000.0)

    res = evaluate_quality_gate(tmp_path, min_fresh_stores=4, min_active_rows=50, max_row_drop_pct=90.0)
    assert res.passed is False
    failed = {c.name for c in res.checks if not c.passed}
    assert "fresh_stores" in failed


def test_quality_gate_fails_on_sharp_row_drop(tmp_path: Path) -> None:
    stores = ["carrefour", "coto", "dia", "disco", "jumbo", "vea"]
    _write_silver_partition(tmp_path, "2026-12-08", stores, rows_per_store=50, base_price=2000.0)
    # Caída de 60% en filas respecto de ayer
    _write_silver_partition(tmp_path, "2026-12-09", stores, rows_per_store=20, base_price=2000.0)

    res = evaluate_quality_gate(tmp_path, min_fresh_stores=4, min_active_rows=50, max_row_drop_pct=40.0)
    assert res.passed is False
    failed = {c.name for c in res.checks if not c.passed}
    assert "row_drop_vs_prev" in failed


def test_quality_gate_fails_on_median_price_anomaly(tmp_path: Path) -> None:
    stores = ["carrefour", "coto", "dia", "disco", "jumbo", "vea"]
    _write_silver_partition(tmp_path, "2026-12-08", stores, rows_per_store=20, base_price=2000.0)
    # Bug de centavos: precios multiplicados x100
    _write_silver_partition(tmp_path, "2026-12-09", stores, rows_per_store=20, base_price=200000.0)

    res = evaluate_quality_gate(
        tmp_path,
        min_fresh_stores=4,
        min_active_rows=50,
        max_row_drop_pct=40.0,
        max_median_price_jump_pct=60.0,
    )
    assert res.passed is False
    failed = {c.name for c in res.checks if not c.passed}
    assert "median_price_sanity" in failed


def test_quality_gate_fails_on_empty_dir(tmp_path: Path) -> None:
    res = evaluate_quality_gate(tmp_path)
    assert res.passed is False
    assert res.checks[0].name == "silver_exists"


# ──────────────────────────────────────────────────────────────
#  Tests de Hugging Face Lakehouse Sync
# ──────────────────────────────────────────────────────────────
def test_build_dataset_card_contains_yaml_configs_and_stats(tmp_path: Path) -> None:
    stores = ["carrefour", "coto", "dia", "jumbo"]
    _write_silver_partition(tmp_path, "2026-12-08", stores, rows_per_store=5)
    _write_silver_partition(tmp_path, "2026-12-09", stores, rows_per_store=5)

    card = build_dataset_card("zebok8/changoradar", tmp_path)
    assert "config_name: silver" in card
    assert 'path: "silver/dt=*/products.parquet"' in card
    assert "2026-12-08" in card
    assert "2026-12-09" in card
    assert "**2 días**" in card
    assert "hf://datasets/zebok8/changoradar/silver/dt=2026-12-09/products.parquet" in card


def test_pull_lakehouse_from_hf_selects_latest_n_days_and_ignores_stray_files(tmp_path: Path) -> None:
    remote_files = [
        "README.md",
        "vtex_prices_legacy.csv",
        "silver/dt=2026-12-01/products.parquet",
        "silver/dt=2026-12-02/products.parquet",
        "silver/dt=2026-12-03/products.parquet",
        "gold/dt=2026-12-02/cross_store_comparison.parquet",
        "gold/dt=2026-12-03/cross_store_comparison.parquet",
        "metrics/latest_run.json",
        "bronze/dt=2026-12-03/store=coto/data.parquet",
    ]
    fake_api = _FakeHfApi(remote_files=remote_files)
    downloaded_patterns: list[str] = []

    def fake_downloader(**kwargs: Any) -> str:
        patterns = kwargs["allow_patterns"]
        downloaded_patterns.extend(patterns)
        local_dir = Path(kwargs["local_dir"])
        for rel in patterns:
            dest = local_dir / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(b"ok")
        return str(local_dir)

    paths = pull_lakehouse_from_hf(
        "zebok8/changoradar",
        tmp_path,
        days=2,
        include_gold=True,
        include_metrics=True,
        include_bronze=False,
        api=fake_api,
        downloader=fake_downloader,
    )
    assert "silver/dt=2026-12-01/products.parquet" not in downloaded_patterns
    assert "silver/dt=2026-12-02/products.parquet" in downloaded_patterns
    assert "silver/dt=2026-12-03/products.parquet" in downloaded_patterns
    assert "gold/dt=2026-12-03/cross_store_comparison.parquet" in downloaded_patterns
    assert "gold/dt=2026-12-02/cross_store_comparison.parquet" not in downloaded_patterns
    assert "metrics/latest_run.json" in downloaded_patterns
    assert "vtex_prices_legacy.csv" not in downloaded_patterns
    assert "bronze/dt=2026-12-03/store=coto/data.parquet" not in downloaded_patterns
    assert len(paths) == 4


def test_push_lakehouse_daily_uses_strict_allow_patterns(tmp_path: Path) -> None:
    _write_silver_partition(tmp_path, "2026-12-09", ["carrefour", "coto"], rows_per_store=5)
    # Archivo suelto legado que NO debe incluirse
    (tmp_path / "vtex_prices_old.csv").write_text("bad,csv", encoding="utf-8")

    fake_api = _FakeHfApi()
    summary = push_lakehouse_to_hf(
        "zebok8/changoradar",
        tmp_path,
        dt="2026-12-09",
        token="hf_test_token",
        api=fake_api,
    )
    assert summary["mode"] == "daily"
    assert summary["dates_uploaded"] == ["2026-12-09"]
    assert len(fake_api.uploads) == 1
    patterns = fake_api.uploads[0]["allow_patterns"]
    assert "silver/dt=2026-12-09/products.parquet" in patterns
    assert "README.md" in patterns
    assert "vtex_prices_old.csv" not in patterns
    assert (tmp_path / "README.md").exists()


def test_push_lakehouse_backfill_skips_existing_remote_dates_and_batches(tmp_path: Path) -> None:
    for d in ("2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"):
        _write_silver_partition(tmp_path, d, ["carrefour"], rows_per_store=3)

    # Simulamos que 2026-12-05 y 2026-12-06 ya estaban subidos en HF
    fake_api = _FakeHfApi(
        remote_files=[
            "silver/dt=2026-12-05/products.parquet",
            "silver/dt=2026-12-06/products.parquet",
        ]
    )
    summary = push_lakehouse_to_hf(
        "zebok8/changoradar",
        tmp_path,
        backfill_all=True,
        include_bronze=False,
        batch_size=2,
        token="hf_test_token",
        api=fake_api,
    )
    assert summary["mode"] == "backfill"
    assert summary["dates_skipped"] == 2
    assert summary["dates_uploaded"] == ["2026-12-07", "2026-12-08", "2026-12-09"]
    # 2 lotes de datos (2 + 1 fechas) + 1 commit final de README/metrics = 3 commits
    assert summary["commits"] == 3
    assert len(fake_api.uploads) == 3


def test_push_lakehouse_requires_token(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("HF_TOKEN", raising=False)
    monkeypatch.delenv("SCRAPER_HF_TOKEN", raising=False)
    _write_silver_partition(tmp_path, "2026-12-09", ["coto"], rows_per_store=2)

    with pytest.raises(ValueError, match="HF_TOKEN"):
        push_lakehouse_to_hf("zebok8/changoradar", tmp_path, api=_FakeHfApi())


def test_ping_healthcheck_noop_when_empty() -> None:
    assert ping_healthcheck("") is False
    assert ping_healthcheck(None) is False


def test_cli_quality_gate_and_hf_card_on_demo(monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    monkeypatch.setattr(sys, "argv", ["scraper", "quality-gate", "--demo", "--min-fresh-stores", "4", "--min-rows", "100"])
    cli_main()
    out = capsys.readouterr().out
    assert "PASS" in out

    monkeypatch.setattr(sys, "argv", ["scraper", "hf", "card", "--demo"])
    cli_main()
    card_out = capsys.readouterr().out
    assert "ChangoRadar" in card_out
    assert "config_name: silver" in card_out


def test_quality_gate_to_dict_serializable(tmp_path: Path) -> None:
    _write_silver_partition(tmp_path, "2026-12-09", ["carrefour", "coto", "dia", "jumbo"], rows_per_store=5)
    res = evaluate_quality_gate(tmp_path, min_fresh_stores=4, min_active_rows=10)
    serialized = json.dumps(res.to_dict())
    assert '"passed": true' in serialized


def test_export_web_bundle_generates_partitioned_v2_catalog(tmp_path: Path) -> None:
    from scraper_precios.pipeline.export_web import export_web_bundle

    demo_dir = Path("data/demo")
    out_dir = tmp_path / "web_out"
    paths = export_web_bundle(demo_dir, out_dir, include_legacy_catalog=False)

    assert "catalog-index" in paths
    assert "search-index" in paths
    assert "analytics" in paths
    assert "quality" in paths
    assert "catalog" not in paths

    idx = json.loads((out_dir / "data" / "catalog-index.json").read_text(encoding="utf-8"))
    assert idx["schema_version"] == 2
    assert len(idx["categories"]) >= 1
    assert len(idx["featured"]) >= 1
    for cat in idx["categories"]:
        cat_file = out_dir / "data" / cat["file"]
        assert cat_file.exists()
        cat_data = json.loads(cat_file.read_text(encoding="utf-8"))
        assert cat_data["count"] == cat["count"]
        assert len(cat_data["items"]) == cat["count"]

    search_idx = json.loads((out_dir / "data" / "search-index.json").read_text(encoding="utf-8"))
    assert search_idx["total_items"] == idx["meta"]["total_items"]
