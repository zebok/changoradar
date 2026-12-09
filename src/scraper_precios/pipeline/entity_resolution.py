"""Entity Resolution cross-store (v1): emparejamiento sin EAN exacto + adjudicación MLX opcional.

Resuelve las dos grandes causas de productos sin match entre supermercados argentinos:
1. Códigos de barras GS1 `20–29` (in-store / peso variable) asignados por cada cadena
   a quesos, fiambres, carnes, verdulería, panadería y especias a granel.
2. Mismo producto de marca comercial con distinto EAN entre cadenas (cambios de packaging,
   ediciones promocionales o EAN ausente).

Arquitectura de 3 etapas con precisión priorizada (>=95%):
- Etapa 1: Normalización GTIN/EAN estándar (descartando prefijos GS1 `2x` de uso interno).
- Etapa 2: Blocking por `(marca_canónica, bucket_tamaño)` + guardas de marca propia y
  variantes críticas (`entera/descremada`, `light/zero`, `sin sal`, `sin lactosa`, `sin tacc`)
  + similitud léxica combinada (Jaccard tokens + SequenceMatcher) + banda de precio (<=2.5x).
- Etapa 3: Banda ambigua (`0.62..0.78`) exportable para adjudicación batch local en Apple Silicon
  (`mlx_lm.server`) y cacheada en `verified_pairs.json` para ejecución determinística en CI.
"""

from __future__ import annotations

import hashlib
import json
import re
from collections import defaultdict
from dataclasses import dataclass, replace
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any

import httpx
import polars as pl
from loguru import logger

from ..filters import normalize_text

# Marcas propias exclusivas de una sola cadena (NUNCA cruzar con otras cadenas)
PRIVATE_LABEL_PREFIXES: tuple[str, ...] = (
    "carrefour",
    "bulnez",
    "dia",
    "supermercados dia",
    "coto",
    "ciudad del lago",
    "top house",
    "jumbo",
    "disco",
    "vea",
    "maxima",
    "check",
    "great value",
)

# Marcas propias compartidas únicamente dentro del grupo Cencosud
CENCOSUD_STORES: frozenset[str] = frozenset({"jumbo", "disco", "vea"})
CENCOSUD_SHARED_BRANDS: tuple[str, ...] = ("cuisine & co", "cuisine y co", "cuisine&co")

GENERIC_BRANDS: frozenset[str] = frozenset({
    "",
    "generico",
    "genérico",
    "sin marca",
    "elaboracion propia",
    "elaboración propia",
    "pescaderia propia",
    "pescadería propia",
    "carniceria propia",
    "carnicería propia",
    "verduleria",
    "verdulería",
    "panaderia",
    "panadería",
    "coto",
})

# Variantes críticas (nutricionales, sabores, cortes) que NUNCA pueden cruzarse si difieren
VARIANT_CONFLICT_TOKENS: frozenset[str] = frozenset({
    "light",
    "zero",
    "diet",
    "descremada",
    "descremado",
    "semidescremada",
    "entera",
    "entero",
    "sin_azucar",
    "sin_sal",
    "sin_lactosa",
    "sin_tacc",
    "sin_gluten",
    "sin_alcohol",
    "integral",
    "suave",
    "intenso",
    "clasico",
    "fuerte",
    "descafeinado",
    "organica",
    "organico",
    "blanco",
    "negro",
    "rojo",
    "verde",
    "amarillo",
    "rosado",
    "tinto",
    "extra_virgen",
    "virgen",
    "comun",
    "especial",
    "premium",
    "bebes",
    "adulto",
    "perro",
    "gato",
    "cachorro",
    # Sabores / variedades frecuentes en retail argentino
    "cacao",
    "chocolate",
    "vainilla",
    "frutilla",
    "ciruela",
    "durazno",
    "limon",
    "naranja",
    "manzana",
    "menta",
    "ajo",
    "ahumada",
    "ahumado",
    "albahaca",
    "picante",
    "hot",
    "dulce_de_leche",
    "fino",
    "grueso",
    # Talles de pañales / ropa interior
    "rn",
    "xg",
    "xxg",
    "xxxg",
    "xs",
    "xl",
    "xxl",
})

_VARIANT_SPEC_RES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\b(?:fps|spf)\s*(\d{1,3})\b"), "fps"),
    (re.compile(r"\btalle\s+(rn|p|m|g|xg|xxg|xxxg|xs|s|l|xl|xxl)\b"), "talle"),
    (re.compile(r"\b(0000|000)\b"), "harina"),
    (re.compile(r"\b(\d{1,3})\s*%"), "pct"),
    (re.compile(r"\bn[°º]?\s*(\d{1,3})\b"), "num"),
)

_NOISE_WORDS: frozenset[str] = frozenset({
    "de", "la", "el", "en", "con", "por", "para", "del", "los", "las", "un", "una",
    "x", "kg", "kgs", "kilo", "kilos", "gr", "grs", "grm", "grms", "g", "gramos",
    "l", "lt", "lts", "litro", "litros", "ml", "cc", "cm3", "u", "unid", "unidades",
    "pack", "paq", "paquete", "bot", "botella", "pet", "lata", "sachet", "caja", "bolsa",
    "pote", "frasco", "sobre", "doypack", "tetrapak", "tetra", "brik", "bandeja", "envase",
    "flowpack", "display", "estuche", "fco", "cj", "bls", "pqt",
})

_COMPOUND_REPLACEMENTS: tuple[tuple[str, str], ...] = (
    ("sin azucar", "sin_azucar"),
    ("sin sal", "sin_sal"),
    ("sin lactosa", "sin_lactosa"),
    ("sin tacc", "sin_tacc"),
    ("sin gluten", "sin_gluten"),
    ("sin alcohol", "sin_alcohol"),
    ("extra virgen", "extra_virgen"),
    ("doble crema", "doble_crema"),
    ("dulce de leche", "dulce_de_leche"),
    ("puro girasol", "girasol"),
    ("aceite de girasol", "aceite girasol"),
    ("aceite de oliva", "aceite oliva"),
    ("aceite de maiz", "aceite maiz"),
    ("queso cremon", "queso cremoso"),
    ("por salut", "porsalut"),
    ("port salut", "porsalut"),
)

_PACK_QTY_RE = re.compile(r"\b(?:x\s*|pack\s*x?\s*)(\d{1,3})\s*(?:u|un|unid|unidades|rollos|saquitos|panales|pañales)?\b")
_WEIGHT_GR_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:grs?|grms?|gramos?|g)\b")
_WEIGHT_KG_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:k(?:g|gs|ilo|ilos)?)\b")
_VOL_ML_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:ml|cc|cm3)\b")
_VOL_L_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:l(?:t|ts|itros?)?)\b")
_PER_KG_RE = re.compile(r"(?:\bx\b|\bpor\b)\s*k(?:g|gs|ilo)\b")


def is_instore_ean(ean: str | None) -> bool:
    """Retorna True si el EAN está ausente o pertenece al rango GS1 `20-29` (interno de tienda)."""
    if not ean:
        return True
    s = str(ean).strip()
    if len(s) < 8 or not s.isdigit():
        return True
    # GS1 prefix 20..29 (13 dígitos empezando por '2') = código interno / peso variable
    return len(s) == 13 and s.startswith("2")


def canonicalize_brand(brand: str | None) -> str:
    """Normaliza la marca eliminando acentos, signos y espacios redundantes."""
    b = normalize_text(brand or "")
    b = re.sub(r"[^a-z0-9& ]+", " ", b)
    b = re.sub(r"\s+", " ", b).strip()
    if not b or b in {"generico", "sin marca"}:
        return ""
    return b


def extract_size_signature(
    name: str,
    weight_kg: float | None = None,
    volume_liters: float | None = None,
    pack_units: int | None = None,
) -> tuple[str, float]:
    """Extrae una tupla `(unidad, valor)` normalizada para blocking de tamaño exacto."""
    if weight_kg is not None and weight_kg > 0:
        return ("kg", round(float(weight_kg), 3))
    if volume_liters is not None and volume_liters > 0:
        return ("l", round(float(volume_liters), 3))

    n = normalize_text(name)
    if m := _WEIGHT_KG_RE.search(n):
        val = float(m.group(1).replace(",", "."))
        if val > 0:
            return ("kg", round(val, 3))
    if m := _WEIGHT_GR_RE.search(n):
        val = float(m.group(1).replace(",", ".")) / 1000.0
        if val > 0:
            return ("kg", round(val, 3))
    if _PER_KG_RE.search(n):
        return ("kg", 1.0)
    if m := _VOL_L_RE.search(n):
        val = float(m.group(1).replace(",", "."))
        if val > 0:
            return ("l", round(val, 3))
    if m := _VOL_ML_RE.search(n):
        val = float(m.group(1).replace(",", ".")) / 1000.0
        if val > 0:
            return ("l", round(val, 3))
    if pack_units is not None and pack_units > 1:
        return ("u", float(pack_units))
    if m := _PACK_QTY_RE.search(n):
        val = int(m.group(1))
        if 2 <= val <= 200:
            return ("u", float(val))
    return ("none", 0.0)


def _is_exclusive_private_label(brand_c: str) -> bool:
    return any(brand_c == p or brand_c.startswith(f"{p} ") for p in PRIVATE_LABEL_PREFIXES)


def _is_cencosud_shared_brand(brand_c: str) -> bool:
    return any(brand_c == p or brand_c.startswith(f"{p} ") for p in CENCOSUD_SHARED_BRANDS)


def normalize_product_tokens(name: str, brand: str = "") -> tuple[frozenset[str], frozenset[str], str]:
    """Extrae tokens significativos, tokens de variante crítica y texto limpio para similitud."""
    text = normalize_text(name)
    for src, dst in _COMPOUND_REPLACEMENTS:
        text = text.replace(src, dst)

    variants: set[str] = set()
    for pat, prefix in _VARIANT_SPEC_RES:
        for m in pat.finditer(text):
            variants.add(f"{prefix}:{m.group(1)}")

    text = re.sub(r"[^a-z0-9_ ]+", " ", text)
    # Quitar números puros de gramaje/tamaño (ya controlados por size_signature)
    raw_tokens = text.split()
    brand_tokens = set(canonicalize_brand(brand).split())

    tokens: set[str] = set()
    for tok in raw_tokens:
        if tok in VARIANT_CONFLICT_TOKENS:
            variants.add(tok)
            tokens.add(tok)
            continue
        if len(tok) <= 1 or tok.isdigit() or tok in _NOISE_WORDS or tok in brand_tokens:
            continue
        # Singularización simple en español (galletitas -> galletita, quesos -> queso)
        stem = tok[:-1] if len(tok) > 4 and tok.endswith("s") and not tok.endswith("ss") else tok
        tokens.add(stem)

    ordered = " ".join(sorted(tokens))
    return frozenset(tokens), frozenset(variants), ordered


def _size_bucket(kind: str, val: float) -> str:
    if kind == "none" or val <= 0:
        return "none"
    # Bucket logarítmico/redondeado al 5% para tolerar 950g vs 1kg o 0.495 vs 0.5
    if kind in {"kg", "l"}:
        if val < 0.1:
            return f"{kind}:{round(val, 3)}"
        if val < 1.0:
            return f"{kind}:{round(val * 20) / 20:.2f}"
        return f"{kind}:{round(val * 10) / 10:.1f}"
    return f"u:{int(round(val))}"


def _sizes_compatible(s1: tuple[str, float], s2: tuple[str, float]) -> bool:
    if s1[0] != s2[0]:
        return False
    if s1[0] == "none":
        return True
    hi = max(s1[1], s2[1])
    if hi <= 0:
        return True
    return abs(s1[1] - s2[1]) / hi <= 0.05


def _pair_key(id_a: str, id_b: str) -> str:
    a, b = sorted([id_a, id_b])
    return f"{a}||{b}"


@dataclass(frozen=True, slots=True)
class CandidateMatchPair:
    """Par candidato evaluado por Entity Resolution."""

    left_key: str
    right_key: str
    left_store: str
    right_store: str
    left_name: str
    right_name: str
    left_brand: str
    right_brand: str
    left_price: float
    right_price: float
    size_bucket: str
    score: float
    band: str  # "auto_match" | "ambiguous" | "verified_match" | "verified_reject"


@dataclass(slots=True)
class EntityResolutionReport:
    """Métricas de impacto y cobertura de Entity Resolution."""

    total_rows: int
    baseline_unique_keys: int
    baseline_cross_store_groups: int
    baseline_match_rate_pct: float
    resolved_unique_groups: int
    resolved_cross_store_groups: int
    resolved_match_rate_pct: float
    instore_ean_rows: int
    new_matches_found: int
    ambiguous_pairs_count: int
    auto_matched_pairs: list[CandidateMatchPair]
    ambiguous_pairs: list[CandidateMatchPair]

    def to_dict(self) -> dict[str, Any]:
        return {
            "total_rows": self.total_rows,
            "baseline_unique_keys": self.baseline_unique_keys,
            "baseline_cross_store_groups": self.baseline_cross_store_groups,
            "baseline_match_rate_pct": self.baseline_match_rate_pct,
            "resolved_unique_groups": self.resolved_unique_groups,
            "resolved_cross_store_groups": self.resolved_cross_store_groups,
            "resolved_match_rate_pct": self.resolved_match_rate_pct,
            "instore_ean_rows": self.instore_ean_rows,
            "new_matches_found": self.new_matches_found,
            "ambiguous_pairs_count": self.ambiguous_pairs_count,
        }


def load_verified_pairs(path: Path | None) -> dict[str, bool]:
    """Carga decisiones cacheadas (humanas o adjudicadas por MLX) desde JSON."""
    if path is None or not path.exists():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            return {str(k): bool(v.get("same_product") if isinstance(v, dict) else v) for k, v in raw.items()}
    except Exception as exc:
        logger.warning("[ER] No se pudo leer {}: {}", path, exc)
    return {}


class _UnionFind:
    def __init__(self, n: int) -> None:
        self.parent = list(range(n))

    def find(self, x: int) -> int:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            if ra < rb:
                self.parent[rb] = ra
            else:
                self.parent[ra] = rb


def resolve_entities(
    df: pl.DataFrame,
    *,
    auto_threshold: float = 0.80,
    ambiguous_threshold: float = 0.62,
    max_price_ratio: float = 2.5,
    verified_pairs_path: Path | None = None,
) -> tuple[pl.DataFrame, EntityResolutionReport]:
    """Enriquece un DataFrame Silver con `canonical_group_id` y `er_match_method`.

    - Mantiene intactos los matches exactos por EAN estándar (`ean:<ean>`).
    - Agrupa productos con EAN GS1 `2x` (interno de tienda), EAN nulo o EAN distinto
      entre cadenas cuando comparten marca + tamaño + alta similitud léxica sin
      conflicto de variantes ni marca propia.
    """
    if df.is_empty():
        empty_report = EntityResolutionReport(
            total_rows=0,
            baseline_unique_keys=0,
            baseline_cross_store_groups=0,
            baseline_match_rate_pct=0.0,
            resolved_unique_groups=0,
            resolved_cross_store_groups=0,
            resolved_match_rate_pct=0.0,
            instore_ean_rows=0,
            new_matches_found=0,
            ambiguous_pairs_count=0,
            auto_matched_pairs=[],
            ambiguous_pairs=[],
        )
        return df, empty_report

    verified = load_verified_pairs(verified_pairs_path)

    # Preparar clave base de cada fila (exacta por EAN si es EAN comercial válido)
    rows = df.to_dicts()
    n_rows = len(rows)

    base_keys: list[str] = []
    instore_count = 0
    for r in rows:
        ean = r.get("ean_clean")
        if ean and not is_instore_ean(ean):
            base_keys.append(f"ean:{str(ean).strip()}")
        else:
            if ean and is_instore_ean(ean):
                instore_count += 1
            base_keys.append(f"sku:{r['store']}:{r['product_id']}")

    # Métricas baseline (solo EAN exacto)
    base_stores_by_key: dict[str, set[str]] = defaultdict(set)
    for k, r in zip(base_keys, rows, strict=True):
        base_stores_by_key[k].add(str(r["store"]))
    baseline_unique = len(base_stores_by_key)
    baseline_cross = sum(1 for st in base_stores_by_key.values() if len(st) >= 2)
    baseline_rate = round((baseline_cross / baseline_unique) * 100.0, 2) if baseline_unique else 0.0

    # Representante único por base_key para blocking ultrarrápido
    key_list = list(base_stores_by_key.keys())
    key_to_idx = {k: i for i, k in enumerate(key_list)}
    rep_rows: list[dict[str, Any]] = [{} for _ in key_list]
    for k, r in zip(base_keys, rows, strict=True):
        idx = key_to_idx[k]
        if not rep_rows[idx]:
            rep_rows[idx] = r

    # Precomputar features por entidad base y armar bloques
    blocks: dict[tuple[str, str], list[int]] = defaultdict(list)
    feats: list[dict[str, Any]] = []

    for idx, r in enumerate(rep_rows):
        brand_c = canonicalize_brand(r.get("brand_clean") or r.get("brand"))
        name_raw = str(r.get("name") or "")
        macro = str(r.get("macro_category") or "otros")
        size_sig = extract_size_signature(
            name_raw,
            r.get("weight_kg"),
            r.get("volume_liters"),
            r.get("pack_units"),
        )
        bucket = _size_bucket(*size_sig)
        tokens, variants, ordered = normalize_product_tokens(name_raw, brand_c)
        price = float(r.get("price") or 0.0)
        key = key_list[idx]
        stores = base_stores_by_key[key]

        feat = {
            "key": key,
            "store": str(r["store"]),
            "stores": stores,
            "is_std_ean": key.startswith("ean:"),
            "brand": brand_c,
            "macro": macro,
            "name": name_raw,
            "size": size_sig,
            "bucket": bucket,
            "tokens": tokens,
            "variants": variants,
            "ordered": ordered,
            "price": price,
        }
        feats.append(feat)

        # Nunca cruzar marcas propias exclusivas entre distintas cadenas
        if _is_exclusive_private_label(brand_c):
            continue
        if len(tokens) < 2:
            continue

        if _is_cencosud_shared_brand(brand_c):
            # Cuisine & Co solo es comparable entre Jumbo, Disco y Vea
            if stores.issubset(CENCOSUD_STORES):
                blocks[(f"cencosud:{brand_c}", bucket)].append(idx)
        elif brand_c and brand_c not in GENERIC_BRANDS:
            blocks[(f"b:{brand_c}", bucket)].append(idx)
        elif not feat["is_std_ean"] and bucket != "none":
            # Pesables/frescos sin marca comercial: block por (macro_category + primer token, bucket)
            first_tok = sorted(tokens)[0]
            blocks[(f"f:{macro}:{first_tok}", bucket)].append(idx)

    uf = _UnionFind(len(key_list))
    auto_matched_pairs: list[CandidateMatchPair] = []
    ambiguous_pairs: list[CandidateMatchPair] = []
    seen_pairs: set[str] = set()

    for block_key, block_indices in blocks.items():
        if len(block_indices) < 2 or len(block_indices) > 250:
            continue
        is_generic_block = block_key[0].startswith("f:")
        for i_pos in range(len(block_indices)):
            i = block_indices[i_pos]
            fa = feats[i]
            for j_pos in range(i_pos + 1, len(block_indices)):
                j = block_indices[j_pos]
                fb = feats[j]

                # Solo cruzar entidades que aporten tiendas diferentes
                if fa["stores"] & fb["stores"]:
                    continue

                pk = _pair_key(fa["key"], fb["key"])
                if pk in seen_pairs:
                    continue
                seen_pairs.add(pk)

                # Guardas estrictas de tamaño, variantes y banda de precio
                if not _sizes_compatible(fa["size"], fb["size"]):
                    continue
                if fa["variants"] != fb["variants"]:
                    continue
                if fa["price"] <= 0 or fb["price"] <= 0:
                    continue
                ratio = max(fa["price"], fb["price"]) / min(fa["price"], fb["price"])
                if ratio > max_price_ratio:
                    continue

                # Similitud léxica combinada
                inter = len(fa["tokens"] & fb["tokens"])
                union = len(fa["tokens"] | fb["tokens"])
                if union == 0 or inter < 2:
                    continue
                jaccard = inter / union
                seq_ratio = SequenceMatcher(None, fa["ordered"], fb["ordered"]).ratio()
                score = round(0.65 * jaccard + 0.35 * seq_ratio, 4)

                # Barra más estricta para bloques sin marca o cuando ambos tienen EAN comercial distinto
                if is_generic_block:
                    effective_auto = max(auto_threshold, 0.85)
                elif fa["is_std_ean"] and fb["is_std_ean"]:
                    effective_auto = auto_threshold + 0.08
                else:
                    effective_auto = auto_threshold

                pair = CandidateMatchPair(
                    left_key=fa["key"],
                    right_key=fb["key"],
                    left_store=fa["store"],
                    right_store=fb["store"],
                    left_name=fa["name"],
                    right_name=fb["name"],
                    left_brand=fa["brand"] or "generico",
                    right_brand=fb["brand"] or "generico",
                    left_price=fa["price"],
                    right_price=fb["price"],
                    size_bucket=fa["bucket"],
                    score=score,
                    band="ambiguous",
                )

                if pk in verified:
                    if verified[pk]:
                        uf.union(i, j)
                        auto_matched_pairs.append(replace(pair, band="verified_match"))
                    continue

                if score >= effective_auto:
                    uf.union(i, j)
                    auto_matched_pairs.append(replace(pair, band="auto_match"))
                elif score >= ambiguous_threshold:
                    ambiguous_pairs.append(pair)

    # Construir IDs canónicos finales y métricas
    root_members: dict[int, list[str]] = defaultdict(list)
    for idx, k in enumerate(key_list):
        root_members[uf.find(idx)].append(k)

    key_to_canonical: dict[str, tuple[str, str]] = {}
    for _root, members in root_members.items():
        if len(members) == 1:
            k = members[0]
            method = "ean_exact" if k.startswith("ean:") else "single_sku"
            key_to_canonical[k] = (k, method)
        else:
            # Preferir el primer EAN estándar como ancla si existe; si no, hash determinístico `er:`
            std_eans = sorted(m for m in members if m.startswith("ean:"))
            if std_eans:
                cid = f"er:{std_eans[0].removeprefix('ean:')}"
            else:
                digest = hashlib.sha1("|".join(sorted(members)).encode("utf-8")).hexdigest()[:12]
                cid = f"er:{digest}"
            for m in members:
                key_to_canonical[m] = (cid, "entity_resolved")

    canonical_ids = [key_to_canonical[k][0] for k in base_keys]
    methods = [key_to_canonical[k][1] for k in base_keys]

    resolved_df = df.with_columns([
        pl.Series("canonical_group_id", canonical_ids),
        pl.Series("er_match_method", methods),
    ])

    resolved_stores_by_group: dict[str, set[str]] = defaultdict(set)
    for cid, r in zip(canonical_ids, rows, strict=True):
        resolved_stores_by_group[cid].add(str(r["store"]))
    resolved_unique = len(resolved_stores_by_group)
    resolved_cross = sum(1 for st in resolved_stores_by_group.values() if len(st) >= 2)
    resolved_rate = round((resolved_cross / resolved_unique) * 100.0, 2) if resolved_unique else 0.0

    report = EntityResolutionReport(
        total_rows=n_rows,
        baseline_unique_keys=baseline_unique,
        baseline_cross_store_groups=baseline_cross,
        baseline_match_rate_pct=baseline_rate,
        resolved_unique_groups=resolved_unique,
        resolved_cross_store_groups=resolved_cross,
        resolved_match_rate_pct=resolved_rate,
        instore_ean_rows=instore_count,
        new_matches_found=len(auto_matched_pairs),
        ambiguous_pairs_count=len(ambiguous_pairs),
        auto_matched_pairs=auto_matched_pairs,
        ambiguous_pairs=ambiguous_pairs,
    )
    return resolved_df, report


def adjudicate_pairs_with_mlx(
    pairs: list[CandidateMatchPair],
    output_path: Path,
    *,
    base_url: str = "http://localhost:8080/v1",
    model: str = "mlx-community/Qwen2.5-14B-Instruct-4bit",
    max_pairs: int = 200,
) -> dict[str, Any]:
    """Adjudica pares ambiguos en batch usando un LLM local OpenAI-compatible (Mac M5 MLX / Ollama).

    Guarda los veredictos en `output_path` (`verified_pairs.json`) de forma incremental y cacheada
    para no re-evaluar pares ya resueltos.
    """
    existing: dict[str, Any] = {}
    if output_path.exists():
        try:
            existing = json.loads(output_path.read_text(encoding="utf-8"))
        except Exception:
            existing = {}

    clean_url = base_url.rstrip("/")
    evaluated = 0
    matched = 0

    with httpx.Client(timeout=45.0) as client:
        for pair in pairs[:max_pairs]:
            pk = _pair_key(pair.left_key, pair.right_key)
            if pk in existing:
                continue

            prompt = (
                "Decidí si estos dos productos de supermercados argentinos son EXACTAMENTE "
                "el mismo producto vendible (misma marca, variedad y tamaño). "
                'Respondé SOLO un JSON: {"same_product": true/false, "reason": "breve"}.\n'
                f"A ({pair.left_store}): {pair.left_name} | marca={pair.left_brand} | precio=${pair.left_price:.0f}\n"
                f"B ({pair.right_store}): {pair.right_name} | marca={pair.right_brand} | precio=${pair.right_price:.0f}"
            )
            try:
                resp = client.post(
                    f"{clean_url}/chat/completions",
                    json={
                        "model": model,
                        "temperature": 0.0,
                        "messages": [
                            {"role": "system", "content": "Sos un experto en catálogos de retail argentino. Respondé únicamente JSON válido."},
                            {"role": "user", "content": prompt},
                        ],
                    },
                )
                resp.raise_for_status()
                content = resp.json()["choices"][0]["message"]["content"]
                m = re.search(r"\{.*\}", content, re.DOTALL)
                parsed = json.loads(m.group(0)) if m else {"same_product": False, "reason": "parse_fallback"}
                is_same = bool(parsed.get("same_product", False))
                existing[pk] = {
                    "same_product": is_same,
                    "reason": str(parsed.get("reason", ""))[:140],
                    "left_name": pair.left_name,
                    "right_name": pair.right_name,
                    "score": pair.score,
                    "model": model,
                }
                evaluated += 1
                if is_same:
                    matched += 1
            except Exception as exc:
                logger.warning("[ER MLX] Error adjudicando par {}: {}", pk, exc)
                break

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(existing, indent=2, ensure_ascii=False), encoding="utf-8")
    return {
        "evaluated_now": evaluated,
        "matched_now": matched,
        "total_cached": len(existing),
        "output_path": str(output_path),
    }


def export_eval_benchmark(report: EntityResolutionReport, output_path: Path, sample_size: int = 300) -> Path:
    """Exporta muestra estratificada de pares para auditoría manual de precisión."""
    half = sample_size // 2
    selected = report.auto_matched_pairs[:half] + report.ambiguous_pairs[:half]
    rows = [
        {
            "pair_key": _pair_key(p.left_key, p.right_key),
            "band": p.band,
            "score": p.score,
            "size_bucket": p.size_bucket,
            "left_store": p.left_store,
            "left_name": p.left_name,
            "left_brand": p.left_brand,
            "left_price": p.left_price,
            "right_store": p.right_store,
            "right_name": p.right_name,
            "right_brand": p.right_brand,
            "right_price": p.right_price,
            "human_label": "",
        }
        for p in selected
    ]
    output_path.parent.mkdir(parents=True, exist_ok=True)
    if rows:
        pl.DataFrame(rows).write_csv(output_path)
    else:
        output_path.write_text("pair_key,band,score,human_label\n", encoding="utf-8")
    return output_path
