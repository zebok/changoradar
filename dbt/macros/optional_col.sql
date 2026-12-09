{% macro optional_source_col(source_name, table_name, col_name, default_sql) %}
  {%- if execute -%}
    {%- set rel = source(source_name, table_name) -%}
    {%- set q -%}
      SELECT COUNT(*) AS cnt
      FROM (DESCRIBE SELECT * FROM {{ rel }})
      WHERE column_name = '{{ col_name }}'
    {%- endset -%}
    {%- set res = run_query(q) -%}
    {%- if res and res.columns[0].values()[0] | int > 0 -%}
      {{ col_name }}
    {%- else -%}
      {{ default_sql }}
    {%- endif -%}
  {%- else -%}
    {{ default_sql }}
  {%- endif -%}
{% endmacro %}

{% macro infer_macro_category_sql(cat_col, name_col) %}
  CASE
    WHEN LOWER(COALESCE({{ cat_col }}, '') || ' ' || COALESCE({{ name_col }}, '')) SIMILAR TO '%(panal|pañal|pampers|huggies|babysec|mundo bebe|mundo bebé|mamadera|chupete)%' THEN 'bebes'
    WHEN LOWER(COALESCE({{ cat_col }}, '') || ' ' || COALESCE({{ name_col }}, '')) SIMILAR TO '%(mascota|alimento.*perro|alimento.*gato|pedigree|whiskas|purina|piedras sanitarias)%' THEN 'mascotas'
    WHEN LOWER(COALESCE({{ cat_col }}, '') || ' ' || COALESCE({{ name_col }}, '')) SIMILAR TO '%(electro|tecnologia|tecnología|televisor|heladera|lavarropa|microondas|cafetera|licuadora|celular|notebook)%' THEN 'electro'
    WHEN LOWER(COALESCE({{ cat_col }}, '') || ' ' || COALESCE({{ name_col }}, '')) SIMILAR TO '%(jugueteria|juguetería|libreria|librería|aire libre|camping|bicicleta|juguete|cuaderno)%' THEN 'tiempo_libre'
    WHEN LOWER(COALESCE({{ cat_col }}, '') || ' ' || COALESCE({{ name_col }}, '')) SIMILAR TO '%(indumentaria|textil|calzado|zapatilla|sabana|sábana|toallon|toallón|almohada)%' THEN 'textil'
    WHEN LOWER(COALESCE({{ cat_col }}, '') || ' ' || COALESCE({{ name_col }}, '')) SIMILAR TO '%(hogar|bazar|ferreteria|ferretería|automotor|jardineria|sarten|sartén|cacerola|lampara led)%' THEN 'hogar'
    WHEN LOWER(COALESCE({{ cat_col }}, '') || ' ' || COALESCE({{ name_col }}, '')) SIMILAR TO '%(limpieza|detergente|lavandina|suavizante|limpiador|desinfectante|rollo de cocina|jabon liquido ropa)%' THEN 'limpieza'
    WHEN LOWER(COALESCE({{ cat_col }}, '') || ' ' || COALESCE({{ name_col }}, '')) SIMILAR TO '%(perfumeria|perfumería|farmacia|shampoo|acondicionador|desodorante|pasta dental|papel higienico|papel higiénico|jabon de tocador)%' THEN 'perfumeria'
    WHEN LOWER(COALESCE({{ cat_col }}, '') || ' ' || COALESCE({{ name_col }}, '')) SIMILAR TO '%(congelad|hamburguesa|milanesa|helado|patitas|nugget)%' THEN 'congelados'
    WHEN LOWER(COALESCE({{ cat_col }}, '') || ' ' || COALESCE({{ name_col }}, '')) SIMILAR TO '%(carniceria|carnicería|carne|pollo|pescado|cerdo|asado|picada|bife|merluza|milanesa)%' THEN 'carnes'
    WHEN LOWER(COALESCE({{ cat_col }}, '') || ' ' || COALESCE({{ name_col }}, '')) SIMILAR TO '%(frutas y verduras|verduleria|verdulería|fruta|verdura|cebolla|tomate redondo|lechuga|banana|manzana|papa negra)%' THEN 'verduleria'
    WHEN LOWER(COALESCE({{ cat_col }}, '') || ' ' || COALESCE({{ name_col }}, '')) SIMILAR TO '%(lacteo|lácteo|leche|queso|yogur|manteca|crema de leche|fiambre|jamon|jamón|salame|huevo|dulce de leche)%' THEN 'lacteos'
    WHEN LOWER(COALESCE({{ cat_col }}, '') || ' ' || COALESCE({{ name_col }}, '')) SIMILAR TO '%(desayuno|yerba|cafe|café|saquito|mermelada|galletita|cereal|avena|alfajor|chocolate|pan lactal|panaderia|panadería)%' THEN 'desayuno'
    WHEN LOWER(COALESCE({{ cat_col }}, '') || ' ' || COALESCE({{ name_col }}, '')) SIMILAR TO '%(bebida|gaseosa|cola|agua mineral|soda|jugo|cerveza|vino|malbec|fernet|whisky|gin|sidra)%' THEN 'bebidas'
    WHEN LOWER(COALESCE({{ cat_col }}, '') || ' ' || COALESCE({{ name_col }}, '')) SIMILAR TO '%(almacen|almacén|aceite|arroz|fideo|pasta|harina|azucar|azúcar|sal fina|lenteja|polenta|salsa|mayonesa|atun|atún|conserva|snack)%' THEN 'almacen'
    ELSE 'otros'
  END
{% endmacro %}
