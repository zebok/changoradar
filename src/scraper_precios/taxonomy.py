"""Taxonomía unificada completa de hipermercado para supermercados argentinos.

Cubre el catálogo completo comercial de las 6 cadenas (Carrefour, Coto, Dia,
Jumbo, Disco y Vea): consumo masivo (Almacén, Bebidas, Lácteos, Carnes,
Verdulería, Panadería, Congelados, Limpieza, Perfumería) + Bebés y Pañales,
Mascotas, Hogar/Bazar/Ferretería, Electro/Tecnología, Textil/Indumentaria y
Juguetería/Librería/Aire Libre. Excluye únicamente categorías no-retail
(test-category, gift-cards, garantía extendida).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

CanonicalCategory = Literal[
    "almacen",
    "bebidas",
    "lacteos_frescos",
    "carnes_pescados",
    "frutas_verduras",
    "panaderia",
    "congelados",
    "limpieza",
    "perfumeria",
    "bebes",
    "mascotas",
    "hogar",
    "electro",
    "textil",
    "tiempo_libre",
]

CANONICAL_CATEGORIES: list[CanonicalCategory] = [
    "almacen",
    "bebidas",
    "lacteos_frescos",
    "carnes_pescados",
    "frutas_verduras",
    "panaderia",
    "congelados",
    "limpieza",
    "perfumeria",
    "bebes",
    "mascotas",
    "hogar",
    "electro",
    "textil",
    "tiempo_libre",
]


@dataclass(frozen=True, slots=True)
class StoreCategoryTarget:
    """Representa una categoría objetivo a extraer en un supermercado puntual."""

    canonical: CanonicalCategory
    identifier: str  # Slug para VTEX (ej. 'mundo-bebe') o group_id para Coto (ej. 'catv00003485')
    display_name: str


# ──────────────────────────────────────────────────────────────
#  Mapeo completo verificado contra las APIs en vivo
# ──────────────────────────────────────────────────────────────

# Carrefour (VTEX) — 18 rubros comerciales
CARREFOUR_CATEGORIES: list[StoreCategoryTarget] = [
    StoreCategoryTarget("almacen", "almacen", "Almacén"),
    StoreCategoryTarget("almacen", "desayuno-y-merienda", "Desayuno y Merienda"),
    StoreCategoryTarget("bebidas", "bebidas", "Bebidas"),
    StoreCategoryTarget("lacteos_frescos", "lacteos-y-productos-frescos", "Lácteos y Productos Frescos"),
    StoreCategoryTarget("carnes_pescados", "carnes-y-pescados", "Carnes y Pescados"),
    StoreCategoryTarget("frutas_verduras", "frutas-y-verduras", "Frutas y Verduras"),
    StoreCategoryTarget("panaderia", "panaderia", "Panadería"),
    StoreCategoryTarget("congelados", "congelados", "Congelados"),
    StoreCategoryTarget("limpieza", "limpieza", "Limpieza"),
    StoreCategoryTarget("perfumeria", "perfumeria-y-farmacia", "Perfumería y Farmacia"),
    StoreCategoryTarget("bebes", "mundo-bebe", "Mundo Bebé y Pañales"),
    StoreCategoryTarget("mascotas", "mascotas", "Mascotas"),
    StoreCategoryTarget("hogar", "hogar", "Hogar y Bazar"),
    StoreCategoryTarget("hogar", "automotor", "Automotor"),
    StoreCategoryTarget("electro", "electro-y-tecnologia", "Electro y Tecnología"),
    StoreCategoryTarget("textil", "indumentaria", "Indumentaria"),
    StoreCategoryTarget("tiempo_libre", "jugueteria-y-libreria", "Juguetería y Librería"),
    StoreCategoryTarget("tiempo_libre", "aire-libre-y-ocio", "Aire Libre y Ocio"),
]

# Cencosud: Jumbo, Disco, Vea (VTEX) — 18 rubros comerciales
CENCOSUD_CATEGORIES: list[StoreCategoryTarget] = [
    StoreCategoryTarget("almacen", "almacen", "Almacén"),
    StoreCategoryTarget("bebidas", "bebidas", "Bebidas"),
    StoreCategoryTarget("lacteos_frescos", "lacteos", "Lácteos"),
    StoreCategoryTarget("lacteos_frescos", "quesos-y-fiambres", "Quesos y Fiambres"),
    StoreCategoryTarget("lacteos_frescos", "pastas-frescas", "Pastas Frescas"),
    StoreCategoryTarget("lacteos_frescos", "rotiseria", "Rotisería"),
    StoreCategoryTarget("carnes_pescados", "carnes", "Carnes"),
    StoreCategoryTarget("carnes_pescados", "pescados-y-mariscos", "Pescados y Mariscos"),
    StoreCategoryTarget("frutas_verduras", "frutas-y-verduras", "Frutas y Verduras"),
    StoreCategoryTarget("panaderia", "panaderia-y-pasteleria", "Panadería y Pastelería"),
    StoreCategoryTarget("congelados", "congelados", "Congelados"),
    StoreCategoryTarget("limpieza", "limpieza", "Limpieza"),
    StoreCategoryTarget("perfumeria", "perfumeria", "Perfumería"),
    StoreCategoryTarget("bebes", "mundo-bebe", "Mundo Bebé y Pañales"),
    StoreCategoryTarget("mascotas", "mascotas", "Mascotas"),
    StoreCategoryTarget("hogar", "hogar-y-textil", "Hogar y Textil"),
    StoreCategoryTarget("electro", "electro", "Electro y Tecnología"),
    StoreCategoryTarget("tiempo_libre", "tiempo-libre", "Tiempo Libre y Aire Libre"),
]

# Dia Online (VTEX) — 16 rubros comerciales
DIA_CATEGORIES: list[StoreCategoryTarget] = [
    StoreCategoryTarget("almacen", "almacen", "Almacén"),
    StoreCategoryTarget("almacen", "desayuno-y-merienda", "Desayuno y Merienda"),
    StoreCategoryTarget("bebidas", "bebidas", "Bebidas"),
    StoreCategoryTarget("lacteos_frescos", "frescos", "Frescos"),
    StoreCategoryTarget("carnes_pescados", "carniceria", "Carnicería"),
    StoreCategoryTarget("frutas_verduras", "frutas-y-verduras", "Frutas y Verduras"),
    StoreCategoryTarget("congelados", "congelados", "Congelados"),
    StoreCategoryTarget("limpieza", "limpieza", "Limpieza"),
    StoreCategoryTarget("perfumeria", "perfumeria", "Perfumería"),
    StoreCategoryTarget("bebes", "bebes-y-ninos", "Bebés y Niños"),
    StoreCategoryTarget("mascotas", "mascotas", "Mascotas"),
    StoreCategoryTarget("hogar", "hogar-y-deco", "Hogar y Deco"),
    StoreCategoryTarget("electro", "electro-hogar", "Electro Hogar"),
    StoreCategoryTarget("electro", "tecnologia", "Tecnología"),
    StoreCategoryTarget("textil", "indumentaria-y-calzado", "Indumentaria y Calzado"),
    StoreCategoryTarget("tiempo_libre", "aire-libre", "Aire Libre"),
]

# Coto Digital (Constructor.io Groups) — desdoblado en subgrupos clave para evitar cortes en >2.500 ítems
COTO_CATEGORIES: list[StoreCategoryTarget] = [
    # Almacén y Panadería
    StoreCategoryTarget("almacen", "catv00001254", "Almacén"),
    StoreCategoryTarget("panaderia", "catv00003530", "Panadería"),
    # Frescos desdoblado (evita truncar Lácteos / Carnes / Verdulería)
    StoreCategoryTarget("lacteos_frescos", "catv00001295", "Lácteos"),
    StoreCategoryTarget("lacteos_frescos", "catv00003769", "Quesos"),
    StoreCategoryTarget("lacteos_frescos", "catv00001299", "Fiambres"),
    StoreCategoryTarget("lacteos_frescos", "catv00001297", "Pastas Frescas y Tapas"),
    StoreCategoryTarget("lacteos_frescos", "catv00001464", "Huevos"),
    StoreCategoryTarget("lacteos_frescos", "catv00001298", "Comidas Elaboradas"),
    StoreCategoryTarget("carnes_pescados", "catv00001292", "Carnicería"),
    StoreCategoryTarget("carnes_pescados", "catv00001462", "Aves"),
    StoreCategoryTarget("carnes_pescados", "catv00001293", "Pescadería"),
    StoreCategoryTarget("frutas_verduras", "catv00003285", "Frutas y Verduras"),
    # Bebidas, Congelados, Limpieza, Perfumería
    StoreCategoryTarget("bebidas", "catv00001256", "Bebidas"),
    StoreCategoryTarget("congelados", "catv00001296", "Congelados"),
    StoreCategoryTarget("limpieza", "catv00001258", "Limpieza"),
    StoreCategoryTarget("perfumeria", "catv00001257", "Perfumería"),
    StoreCategoryTarget("perfumeria", "catv00001309", "Farmacia"),
    # Bebés y Pañales (antes cortado dentro de Perfumería)
    StoreCategoryTarget("bebes", "catv00003485", "Pañales y Productos para Incontinencia"),
    StoreCategoryTarget("bebes", "catv00001313", "Cuidado del Bebé y la Mamá"),
    StoreCategoryTarget("bebes", "catv00002976", "Alimento de Bebés y Niños"),
    StoreCategoryTarget("bebes", "catv00004793", "Accesorios para Bebé"),
    # Mascotas (antes dentro de Hogar >26k ítems)
    StoreCategoryTarget("mascotas", "catv00006878", "Mascotas"),
    # Hogar, Bazar, Ferretería y Automotor
    StoreCategoryTarget("hogar", "catv00005757", "Bazar"),
    StoreCategoryTarget("hogar", "catv00005764", "Uso Diario Hogar"),
    StoreCategoryTarget("hogar", "catv00001362", "Iluminación y Electricidad"),
    StoreCategoryTarget("hogar", "catv00006489", "Ferretería"),
    StoreCategoryTarget("hogar", "catv00002118", "Decoración"),
    StoreCategoryTarget("hogar", "catv00001366", "Jardinería"),
    StoreCategoryTarget("hogar", "catv00006396", "Muebles"),
    StoreCategoryTarget("hogar", "catv00006487", "Automotor"),
    # Electro y Tecnología
    StoreCategoryTarget("electro", "catv00001990", "Electro y Tecnología"),
    # Textil e Indumentaria (rubros principales)
    StoreCategoryTarget("textil", "catv00005749", "Ropa de Cama"),
    StoreCategoryTarget("textil", "catv00004938", "Cocina y Mesa Textil"),
    StoreCategoryTarget("textil", "catv00004929", "Baño Textil"),
    StoreCategoryTarget("textil", "catv00001353", "Calzado"),
    StoreCategoryTarget("textil", "catv00005401", "Indumentaria Bebés"),
    # Juguetería, Librería y Aire Libre
    StoreCategoryTarget("tiempo_libre", "catv00004335", "Juguetería"),
    StoreCategoryTarget("tiempo_libre", "catv00002398", "Librería"),
    StoreCategoryTarget("tiempo_libre", "catv00001261", "Aire Libre y Deportes"),
]

STORE_CATEGORY_REGISTRY: dict[str, list[StoreCategoryTarget]] = {
    "carrefour": CARREFOUR_CATEGORIES,
    "jumbo": CENCOSUD_CATEGORIES,
    "disco": CENCOSUD_CATEGORIES,
    "vea": CENCOSUD_CATEGORIES,
    "dia": DIA_CATEGORIES,
    "coto": COTO_CATEGORIES,
}


def get_store_categories(
    store_key: str,
    canonical_filter: list[str] | None = None,
) -> list[StoreCategoryTarget]:
    """Retorna las categorías objetivo para un supermercado, opcionalmente filtradas.

    Args:
        store_key: Identificador de la tienda ('carrefour', 'jumbo', 'coto', etc.)
        canonical_filter: Lista de categorías canónicas ('almacen', 'bebes', 'electro', etc.).
                          Si es None, devuelve todo el catálogo configurado para la cadena.
    """
    key = store_key.lower().strip()
    targets = STORE_CATEGORY_REGISTRY.get(key, [])

    if not canonical_filter:
        return list(targets)

    filter_set = {c.lower().strip() for c in canonical_filter}
    return [t for t in targets if t.canonical in filter_set]
