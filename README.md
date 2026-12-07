# Ubicaciones de Territorio

App web instalable (PWA) para guardar en el celular la ubicación de cada casa mientras se recorre el territorio. Cada ubicación lleva etiquetas y observaciones. La app funciona sin internet y permite compartir por WhatsApp.

- Etiquetas fijas: **No en casa**, **No visitar**, **Quiere estudio**, y las que el usuario cree.
- Las ubicaciones se agrupan por número de territorio.
- Mapa con los puntos de colores según la etiqueta (OpenStreetMap).
- Se puede compartir como **mensaje** de WhatsApp (con un enlace de Google Maps por lugar) o como **archivo** para importar en la app de otra persona.
- Los datos se guardan solo en el celular (IndexedDB). No hay servidor.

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
node --test tests/data.test.mjs
```

## Notas

- El GPS funciona sin internet. El mapa necesita conexión la primera vez; las zonas que ya se vieron quedan guardadas para usarlas sin conexión.
- En iPhone, Safari puede borrar los datos de una app que no se abre por varias semanas. Conviene compartir el territorio pronto o crear un respaldo (Ajustes → Crear respaldo).
- Leaflet 1.9.4 (`vendor/leaflet`) y qrcode-generator 1.4.4 (`vendor/qrcode`, licencia MIT) están incluidos para que funcionen sin conexión.
