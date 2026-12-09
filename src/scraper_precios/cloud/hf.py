"""Sincronización del Lakehouse Medallion (Parquet ZSTD) con Hugging Face Datasets ($0).

Responsabilidades:
- Generar un Dataset Card (`README.md`) con YAML `configs` compatible con el
  Hugging Face Dataset Viewer y consultas directas DuckDB (`hf://`).
- Pull incremental (`pull_lakehouse_from_hf`): descarga únicamente los últimos N
  días de Silver + métricas (y opcionalmente el último Gold) para Carry-Forward
  y curvas de inflación sin crecer sin límite en GitHub Actions.
- Push atómico diario o backfill en lotes resumibles (`push_lakehouse_to_hf`),
  aplicando una lista blanca estricta de rutas Medallion para nunca subir
  archivos temporales o legados sueltos.
- Ping opcional a Healthchecks.io para observabilidad de crons.
"""

from __future__ import annotations

import os
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

import httpx
import polars as pl
from loguru import logger

from ..storage.parquet import get_current_date_partition, list_silver_partitions

try:
    from huggingface_hub import HfApi, snapshot_download

    HF_HUB_AVAILABLE = True
except ImportError:  # pragma: no cover - dependencia instalada en pyproject.toml
    HF_HUB_AVAILABLE = False
    HfApi = None  # type: ignore[assignment]
    snapshot_download = None  # type: ignore[assignment]

_SILVER_DT_RE = re.compile(r"^silver/dt=(\d{4}-\d{2}-\d{2})/products\.parquet$")
_GOLD_DT_RE = re.compile(r"^gold/dt=(\d{4}-\d{2}-\d{2})/[^/]+\.parquet$")
_BRONZE_DT_RE = re.compile(r"^bronze/dt=(\d{4}-\d{2}-\d{2})/store=[^/]+/data\.parquet$")


def _resolve_hf_token(token: str | None = None) -> str | None:
    raw = token if token is not None else (os.getenv("HF_TOKEN") or os.getenv("SCRAPER_HF_TOKEN") or "")
    cleaned = raw.strip()
    return cleaned or None


def _require_hf_hub() -> None:
    if not HF_HUB_AVAILABLE:
        raise RuntimeError(
            "huggingface-hub no está instalado. Ejecutá `uv sync` para habilitar la sincronización con HF."
        )


def _discover_local_dates(base_dir: Path) -> list[str]:
    dates: set[str] = set()
    for layer in ("bronze", "silver", "gold"):
        layer_dir = base_dir / layer
        if not layer_dir.exists():
            continue
        for entry in layer_dir.glob("dt=*"):
            if entry.is_dir():
                dt = entry.name.replace("dt=", "", 1)
                if re.fullmatch(r"\d{4}-\d{2}-\d{2}", dt):
                    dates.add(dt)
    return sorted(dates)


def _build_date_allow_patterns(dates: list[str], *, include_bronze: bool = True) -> list[str]:
    patterns: list[str] = []
    for dt in dates:
        patterns.append(f"silver/dt={dt}/products.parquet")
        patterns.append(f"gold/dt={dt}/*.parquet")
        if include_bronze:
            patterns.append(f"bronze/dt={dt}/store=*/data.parquet")
    return patterns


def build_dataset_card(repo_id: str, base_dir: Path) -> str:
    """Construye el Dataset Card (`README.md`) con configuración YAML para HF Viewer."""
    partitions = list_silver_partitions(base_dir)
    first_dt = partitions[0][0] if partitions else "N/A"
    last_dt = partitions[-1][0] if partitions else "N/A"
    days_count = len(partitions)

    latest_rows = 0
    latest_eans = 0
    stores_list: list[str] = []
    if partitions:
        try:
            df = pl.read_parquet(partitions[-1][1])
            latest_rows = len(df)
            if "ean_clean" in df.columns:
                latest_eans = int(
                    df.filter(pl.col("ean_clean").is_not_null() & (pl.col("ean_clean") != ""))[
                        "ean_clean"
                    ].n_unique()
                )
            elif "ean" in df.columns:
                latest_eans = int(df["ean"].drop_nulls().n_unique())
            if "store" in df.columns:
                stores_list = sorted(str(s) for s in df["store"].drop_nulls().unique().to_list())
        except Exception as exc:
            logger.debug("[HF] No se pudieron leer estadísticas del último Silver: {}", exc)

    stores_label = ", ".join(s.title() for s in stores_list) if stores_list else (
        "Carrefour, Coto, Dia, Disco, Jumbo, Vea"
    )
    updated_utc = datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")

    return f"""---
license: mit
language:
  - es
pretty_name: ChangoRadar — Precios Diarios de Supermercados Argentinos (Lakehouse Medallion)
tags:
  - argentina
  - supermarkets
  - retail
  - prices
  - inflation
  - parquet
  - lakehouse
  - duckdb
  - changoradar
task_categories:
  - tabular-regression
  - other
configs:
  - config_name: silver
    default: true
    data_files:
      - split: train
        path: "silver/dt=*/products.parquet"
  - config_name: gold_cross_store
    data_files:
      - split: train
        path: "gold/dt=*/cross_store_comparison.parquet"
  - config_name: gold_competitiveness
    data_files:
      - split: train
        path: "gold/dt=*/store_competitiveness.parquet"
  - config_name: gold_basket_index
    data_files:
      - split: train
        path: "gold/dt=*/daily_basket_index.parquet"
  - config_name: gold_price_changes
    data_files:
      - split: train
        path: "gold/dt=*/price_changes.parquet"
---

# 🛒 ChangoRadar — Open Supermarket Price Lakehouse (Argentina)

Dataset abierto y actualizado diariamente en formato **Apache Parquet (ZSTD)** con arquitectura **Medallion (Bronze → Silver → Gold)** particionada estilo Hive (`dt=YYYY-MM-DD`).

- **Web App / PWA:** https://zebok.github.io/changoradar/
- **Código fuente y pipeline ETL:** https://github.com/zebok/changoradar
- **Cadenas cubiertas:** {stores_label}
- **Cobertura temporal:** `{first_dt}` → `{last_dt}` (**{days_count} días**)
- **Último snapshot Silver (`{last_dt}`):** {latest_rows:,} registros · {latest_eans:,} EANs únicos
- **Actualizado:** {updated_utc}

> **Aviso de referencia:** los precios provienen de los catálogos públicos online oficiales de cada cadena y tienen carácter estrictamente referencial (pueden variar por sucursal física o localidad).

## Estructura del Lakehouse

```text
{repo_id}/
├── bronze/dt=YYYY-MM-DD/store=<cadena>/data.parquet   # Registros crudos por cadena
├── silver/dt=YYYY-MM-DD/products.parquet              # Catálogo limpio, tipado, $/kg y $/L
├── gold/dt=YYYY-MM-DD/
│   ├── cross_store_comparison.parquet                 # Mismo EAN comparado entre cadenas
│   ├── store_competitiveness.parquet                  # Win-rate e índice vs mediana
│   ├── daily_basket_index.parquet                     # Evolución diaria de canasta
│   └── price_changes.parquet                          # Variaciones históricas de precios
└── metrics/
    ├── latest_run.json                                # Reporte de calidad de la última corrida
    └── run_history.parquet                            # Histórico de observabilidad ETL
```

## Consulta directa con DuckDB (sin descargar todo el dataset)

```sql
-- Top 10 productos con mayor brecha de precio entre supermercados en el último día
SELECT
    store,
    COUNT(*) AS skus,
    ROUND(MEDIAN(price), 2) AS median_price_ars
FROM read_parquet('hf://datasets/{repo_id}/silver/dt={last_dt}/products.parquet')
GROUP BY store
ORDER BY median_price_ars ASC;
```

## Licencia

Distribuido bajo licencia **MIT** (código y procesamiento). Los nombres de marcas y cadenas pertenecen a sus respectivos titulares.
"""


def ensure_hf_dataset_repo(
    repo_id: str,
    *,
    token: str | None = None,
    private: bool = False,
    api: Any | None = None,
) -> str:
    """Crea el repositorio dataset en Hugging Face si todavía no existe."""
    _require_hf_hub()
    resolved_token = _resolve_hf_token(token)
    client = api or HfApi(token=resolved_token)
    url = client.create_repo(
        repo_id=repo_id,
        repo_type="dataset",
        private=private,
        exist_ok=True,
        token=resolved_token,
    )
    logger.info("[HF] Repositorio dataset verificado: {}", url)
    return str(url)


def pull_lakehouse_from_hf(
    repo_id: str,
    base_dir: Path,
    *,
    days: int = 35,
    include_gold: bool = True,
    include_metrics: bool = True,
    include_bronze: bool = False,
    force: bool = False,
    token: str | None = None,
    api: Any | None = None,
    downloader: Any | None = None,
) -> list[Path]:
    """Descarga incrementalmente los últimos `days` snapshots desde Hugging Face Datasets.

    Selecciona únicamente las particiones más recientes (`silver/dt=*`, último `gold/dt=*`
    y `metrics/*`) para mantener el consumo de ancho de banda acotado en GitHub Actions.
    """
    _require_hf_hub()
    resolved_token = _resolve_hf_token(token)
    client = api or HfApi(token=resolved_token)
    dl_fn = downloader or snapshot_download

    try:
        repo_files = client.list_repo_files(
            repo_id=repo_id,
            repo_type="dataset",
            token=resolved_token,
        )
    except Exception as exc:
        logger.warning("[HF] No se pudo listar el dataset '{}' (¿aún no existe?): {}", repo_id, exc)
        return []

    silver_by_dt: dict[str, str] = {}
    gold_by_dt: dict[str, list[str]] = {}
    bronze_by_dt: dict[str, list[str]] = {}
    metrics_files: list[str] = []

    for rel_path in repo_files:
        if m := _SILVER_DT_RE.match(rel_path):
            silver_by_dt[m.group(1)] = rel_path
        elif m := _GOLD_DT_RE.match(rel_path):
            gold_by_dt.setdefault(m.group(1), []).append(rel_path)
        elif m := _BRONZE_DT_RE.match(rel_path):
            bronze_by_dt.setdefault(m.group(1), []).append(rel_path)
        elif rel_path in {"metrics/latest_run.json", "metrics/run_history.parquet"}:
            metrics_files.append(rel_path)

    sorted_silver_dts = sorted(silver_by_dt.keys())
    selected_dts = sorted_silver_dts[-days:] if days > 0 else sorted_silver_dts

    wanted_files: list[str] = [silver_by_dt[dt] for dt in selected_dts]

    if include_gold and gold_by_dt:
        latest_gold_dt = sorted(gold_by_dt.keys())[-1]
        wanted_files.extend(sorted(gold_by_dt[latest_gold_dt]))

    if include_bronze:
        for dt in selected_dts:
            wanted_files.extend(sorted(bronze_by_dt.get(dt, [])))

    if include_metrics:
        wanted_files.extend(sorted(metrics_files))

    if not wanted_files:
        logger.info("[HF] El dataset '{}' no tiene archivos Parquet para sincronizar.", repo_id)
        return []

    base_dir.mkdir(parents=True, exist_ok=True)
    if force:
        to_download = wanted_files
    else:
        to_download = [
            rel for rel in wanted_files if rel.startswith("metrics/") or not (base_dir / rel).exists()
        ]

    if not to_download:
        logger.info("[HF] Todos los snapshots seleccionados ({} archivos) ya existen en local.", len(wanted_files))
        return [base_dir / rel for rel in wanted_files if (base_dir / rel).exists()]

    logger.info(
        "[HF] Descargando {} archivos ({} días Silver) desde '{}' hacia {}...",
        len(to_download),
        len(selected_dts),
        repo_id,
        base_dir,
    )
    dl_fn(
        repo_id=repo_id,
        repo_type="dataset",
        local_dir=base_dir,
        allow_patterns=to_download,
        force_download=force,
        token=resolved_token,
    )

    downloaded = [base_dir / rel for rel in to_download if (base_dir / rel).exists()]
    logger.success("[HF] Sincronización pull completada ({} archivos disponibles).", len(downloaded))
    return downloaded


def push_lakehouse_to_hf(
    repo_id: str,
    base_dir: Path,
    *,
    dt: str | None = None,
    backfill_all: bool = False,
    include_bronze: bool = True,
    batch_size: int = 10,
    private: bool = False,
    token: str | None = None,
    commit_message: str | None = None,
    api: Any | None = None,
) -> dict[str, Any]:
    """Publica particiones Medallion y Dataset Card en Hugging Face Datasets.

    - En modo diario (`backfill_all=False`), sube únicamente la partición `dt`
      (o la partición Silver más reciente) + `metrics/` + `README.md` en 1 commit.
    - En modo backfill (`backfill_all=True`), consulta qué fechas ya existen en HF
      y sube las faltantes en lotes resumibles de `batch_size` fechas por commit.
    """
    _require_hf_hub()
    resolved_token = _resolve_hf_token(token)
    if not resolved_token:
        raise ValueError(
            "Falta HF_TOKEN para publicar en Hugging Face. Configurá la variable HF_TOKEN o pasá --token."
        )

    client = api or HfApi(token=resolved_token)
    repo_url = ensure_hf_dataset_repo(repo_id, token=resolved_token, private=private, api=client)

    base_dir.mkdir(parents=True, exist_ok=True)
    readme_path = base_dir / "README.md"
    readme_path.write_text(build_dataset_card(repo_id, base_dir), encoding="utf-8")

    ignore_patterns = [".cache/**", "**/.DS_Store", "*.csv", "vtex_prices_*"]

    if not backfill_all:
        partitions = list_silver_partitions(base_dir)
        target_dt = dt or (partitions[-1][0] if partitions else get_current_date_partition())
        allow_patterns = [
            "README.md",
            "metrics/latest_run.json",
            "metrics/run_history.parquet",
            *_build_date_allow_patterns([target_dt], include_bronze=include_bronze),
        ]
        msg = commit_message or f"data(lakehouse): daily partition dt={target_dt}"
        logger.info("[HF] Publicando partición dt={} en '{}'...", target_dt, repo_id)
        client.upload_folder(
            repo_id=repo_id,
            folder_path=base_dir,
            repo_type="dataset",
            allow_patterns=allow_patterns,
            ignore_patterns=ignore_patterns,
            commit_message=msg,
            token=resolved_token,
        )
        logger.success("[HF] Partición dt={} publicada en {}", target_dt, repo_url)
        return {
            "repo_id": repo_id,
            "repo_url": repo_url,
            "mode": "daily",
            "dates_uploaded": [target_dt],
            "commits": 1,
        }

    # Modo backfill resumible en lotes por fecha
    all_local_dates = _discover_local_dates(base_dir)
    if not all_local_dates:
        raise ValueError(f"No se encontraron particiones dt=* en {base_dir}")

    try:
        existing_remote = set(
            client.list_repo_files(repo_id=repo_id, repo_type="dataset", token=resolved_token)
        )
    except Exception:
        existing_remote = set()

    pending_dates: list[str] = []
    for d in all_local_dates:
        silver_rel = f"silver/dt={d}/products.parquet"
        has_local_silver = (base_dir / silver_rel).exists()
        bronze_dir = base_dir / "bronze" / f"dt={d}"
        local_bronze_rels = (
            [str(p.relative_to(base_dir)) for p in bronze_dir.glob("store=*/data.parquet")]
            if include_bronze and bronze_dir.exists()
            else []
        )
        gold_dir = base_dir / "gold" / f"dt={d}"
        local_gold_rels = (
            [str(p.relative_to(base_dir)) for p in gold_dir.glob("*.parquet")]
            if gold_dir.exists()
            else []
        )

        expected_rels = (
            ([silver_rel] if has_local_silver else []) + local_gold_rels + local_bronze_rels
        )
        if any(rel not in existing_remote for rel in expected_rels):
            pending_dates.append(d)

    commits_made = 0
    chunk = max(1, batch_size)
    for idx in range(0, len(pending_dates), chunk):
        batch = pending_dates[idx : idx + chunk]
        allow_patterns = _build_date_allow_patterns(batch, include_bronze=include_bronze)
        batch_msg = (
            commit_message
            or f"data(lakehouse): backfill {batch[0]}..{batch[-1]} ({len(batch)} days)"
        )
        logger.info(
            "[HF] Subiendo lote {}/{} ({} → {}, {} días)...",
            (idx // chunk) + 1,
            (len(pending_dates) + chunk - 1) // chunk,
            batch[0],
            batch[-1],
            len(batch),
        )
        client.upload_folder(
            repo_id=repo_id,
            folder_path=base_dir,
            repo_type="dataset",
            allow_patterns=allow_patterns,
            ignore_patterns=ignore_patterns,
            commit_message=batch_msg,
            token=resolved_token,
        )
        commits_made += 1

    # Commit final con Dataset Card + métricas actualizadas
    client.upload_folder(
        repo_id=repo_id,
        folder_path=base_dir,
        repo_type="dataset",
        allow_patterns=["README.md", "metrics/latest_run.json", "metrics/run_history.parquet"],
        ignore_patterns=ignore_patterns,
        commit_message="docs(dataset): update Dataset Card and pipeline metrics",
        token=resolved_token,
    )
    commits_made += 1

    logger.success(
        "[HF] Backfill completado en {} ({} fechas nuevas, {} commits).",
        repo_url,
        len(pending_dates),
        commits_made,
    )
    return {
        "repo_id": repo_id,
        "repo_url": repo_url,
        "mode": "backfill",
        "dates_total": len(all_local_dates),
        "dates_uploaded": pending_dates,
        "dates_skipped": len(all_local_dates) - len(pending_dates),
        "commits": commits_made,
    }


def ping_healthcheck(
    ping_url: str | None,
    *,
    status: Literal["start", "ok", "fail"] = "ok",
    body: str = "",
    timeout: float = 8.0,
) -> bool:
    """Envía un ping opcional a Healthchecks.io sin bloquear el pipeline ante fallos de red."""
    url = (ping_url or "").strip().rstrip("/")
    if not url:
        return False

    target = url if status == "ok" else f"{url}/{status}"
    try:
        resp = httpx.post(target, content=body.encode("utf-8"), timeout=timeout)
        ok = resp.status_code < 400
        if not ok:
            logger.warning("[Healthchecks] Respuesta HTTP {} al hacer ping ({})", resp.status_code, status)
        return ok
    except Exception as exc:
        logger.warning("[Healthchecks] No se pudo enviar ping ({}): {}", status, exc)
        return False
