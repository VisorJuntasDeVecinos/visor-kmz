# Visor territorial de Yumbel

[Abrir el visor](https://visorjuntasdevecinos.github.io/visor-kmz/)

Mapa público de las juntas de vecinos, las unidades vecinales y el límite comunal de Yumbel. Funciona como sitio estático en GitHub Pages.

## Capas y controles

- Mapa a pantalla completa con barra superior, buscador y panel de capas plegable; funciona en celular y escritorio.
- Buscador de juntas por su nombre propio (no hace falta escribir "JJ.VV"), por número o por unidad vecinal. Ignora tildes y mayúsculas.
- Capas: juntas de vecinos (con su ficha y enlace a Google Maps), unidades vecinales (desactivadas al cargar) y límite comunal. Las etiquetas evitan superponerse.
- Mapa base sin API key: calles (OpenStreetMap), satélite y relieve (Esri).

## Datos

Los GeoJSON de `data/` se exportaron desde las dos capas del proyecto QGIS abierto, conservando sus geometrías y atributos, en WGS 84 (EPSG:4326), con siete decimales y sin simplificación:

| Archivo | Capa de origen | Registros |
| --- | --- | ---: |
| `data/limite_yumbel.geojson` | Comuna de Yumbel | 1 |
| `data/unidades_vecinales.geojson` | unidades_vecinales_junio2026_v1, filtro `"t_com_nom" = 'YUMBEL'` | 27 |

Se conservan los nombres y códigos de origen. Las unidades con igual nombre se distinguen por código. Los campos adicionales `nombre`, `codigo`, `color`, `etiqueta_lat`, `etiqueta_lng` y `area_km2` sirven para representar y etiquetar el mapa. Las etiquetas se ubican dentro de los polígonos mediante el polo de inaccesibilidad calculado en UTM 18S.

`JuntasDeVecinos.kmz` se mantiene como fuente de las juntas y sus fichas. Los contenidos de las fichas corresponden al archivo original.

## Desarrollo

No requiere compilación. Servir esta carpeta por HTTP, por ejemplo con `python -m http.server 8765`, y abrir `http://localhost:8765/`. Requiere conexión para cargar Leaflet, JSZip, Omnivore y la cartografía de Esri.
