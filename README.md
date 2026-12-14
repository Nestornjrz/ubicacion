# Ubicaciones de Territorio

App web instalable (PWA) para guardar en el celular la ubicación de cada casa mientras se recorre el territorio. Cada ubicación lleva etiquetas y observaciones. La app funciona sin internet y permite compartir por WhatsApp.

- Etiquetas fijas: **No en casa**, **No atiende**, **Quiere estudio**, y las que el usuario cree.
- Para guardar una ubicación hay dos pasos: primero se elige la etiqueta (un toque) y después se ve el mapa grande con la dirección y las observaciones. El GPS empieza a leer desde el primer paso.
- Las ubicaciones se agrupan por número de territorio.
- Mapa con los puntos de colores según la etiqueta (OpenStreetMap).
- Se puede compartir como **mensaje** de WhatsApp (con un enlace de Google Maps por lugar) o como **archivo** para importar en la app de otra persona.
- Los datos se guardan solo en el celular (IndexedDB). No hay servidor.

## Secciones

La barra de abajo tiene dos botones:

- **No en casa:** las ubicaciones guardadas, con su lista, mapa y ajustes.
- **Territorios:** los 40 territorios y el mapa general. Al tocar un número se abre la tarjeta S-12-S, que se puede ampliar con dos dedos o con doble toque y girar para verla más grande. Abajo está el botón **Ver en Google Maps**. Los territorios cedidos se ven en gris y con la marca **Cedido**.

En los mapas de **No en casa** se ve el perímetro del territorio elegido, resaltado, y el de los demás en gris. Al guardar un punto que cae fuera del perímetro, la app avisa (se puede guardar igual). Los perímetros salen del mapa general de Google My Maps y se guardan en [js/perimetros-data.js](js/perimetros-data.js). Si corriges un perímetro en My Maps, actualízalos con `node tools/actualizar-perimetros.mjs`, sube `VERSION` en `sw.js` y publica.

Para marcar o desmarcar un territorio cedido, cambia la lista `CEDIDOS` en [js/territorios-data.js](js/territorios-data.js) y publica. Los enlaces de Google Maps están en el mismo archivo. Las tarjetas están en la carpeta `terr/` (`terr-1.webp` … `terr-40.webp`, y `terr-999.webp` para el mapa general). Si cambias una imagen, sube `TARJETAS_CACHE` en `js/territorios-data.js` y en `sw.js` (por ejemplo de `tarjetas-v1` a `tarjetas-v2`).

Cada tarjeta queda guardada en el celular la primera vez que se abre. Con **Descargar todas las tarjetas** se guardan las 41 de una vez (unos 4 MB) para verlas sin internet.

## Publicar en GitHub Pages

1. Sube el código a la rama `main` del repositorio.
2. En GitHub, ve a **Settings → Pages**.
3. En *Source* elige **Deploy from a branch**, luego la rama **main** y la carpeta **/ (root)**. Guarda.
4. En uno o dos minutos la app queda disponible en `https://<usuario>.github.io/<repositorio>/`.

## Instalar en el celular

- **Android (Chrome):** abre el enlace y toca **Instalar**. Si no aparece, usa el menú ⋮ → *Agregar a la pantalla principal*.
- **iPhone (Safari):** abre el enlace, toca **Compartir** y luego **Agregar a inicio**.

## Recibir un archivo por WhatsApp

- **Android (app instalada):** en WhatsApp mantén presionado el archivo, toca **Compartir** y elige **Territorio**. La app se abre e importa las ubicaciones.
- **iPhone:** en WhatsApp abre el archivo, toca Compartir → **Guardar en Archivos**. Luego, en la app: Ajustes → **Importar archivo**.

## Analizar en Excel o Power BI

En la app: **Ajustes → Exportar CSV**. Se genera `ubicaciones-AAAA-MM-DD.csv` con todos los territorios: una fila por lugar y una columna **Sí/No** por cada etiqueta. También trae dirección, observaciones, latitud, longitud, precisión, quién lo registró, fecha, enlace de Google Maps e ID.

- Si el celular está en español con coma decimal, el archivo usa `;` entre columnas y coma decimal, que es lo que espera Excel en español.
- **Power BI:** Obtener datos → **Texto/CSV**. Marca `Latitud` y `Longitud` con la categoría de datos Latitud/Longitud para usar el mapa.
- Si combinas archivos de varias personas, quita los duplicados por la columna `ID`.

## Publicar una versión nueva

Cada vez que cambies archivos de la app, sube el número de `VERSION` en [sw.js](sw.js), por ejemplo de `v1` a `v2`. Así los celulares descargan la versión nueva. La app avisa con un botón **Actualizar**.

Si agregas un archivo nuevo (JS, CSS o un ícono), agrégalo también a la lista `SHELL` en `sw.js`.

## Probar en la computadora

```sh
python -m http.server 8000
# abrir http://localhost:8000
node --test tests/*.test.mjs
```

La vista satelital no carga en `localhost`: la clave de MapTiler solo acepta pedidos desde `nestornjrz.github.io`.

## Notas

- El GPS funciona sin internet. El mapa necesita conexión la primera vez; las zonas que ya se vieron quedan guardadas para usarlas sin conexión.
- Al marcar una ubicación, la app promedia las lecturas buenas del GPS (±15 m o menos). Con ±4 m o menos se guarda directo; entre 4 y 15 m, antes de guardar pide revisar el pin en el mapa (en satélite si hay internet).
- La vista satelital es de MapTiler (plan gratis, cupo mensual). La clave está en [js/map.js](js/map.js) y en [cloud.maptiler.com](https://cloud.maptiler.com/account/keys/) está limitada al dominio del sitio. El consumo se ve en **Analytics**.
- En iPhone, Safari puede borrar los datos de una app que no se abre por varias semanas. Conviene compartir el territorio pronto o crear un respaldo (Ajustes → Crear respaldo).
- Leaflet 1.9.4 (`vendor/leaflet`) y qrcode-generator 1.4.4 (`vendor/qrcode`, licencia MIT) están incluidos para que funcionen sin conexión.
