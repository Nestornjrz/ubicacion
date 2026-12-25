# Ubicaciones de Territorio

App web instalable (PWA) para guardar en el celular la ubicación de cada casa mientras se recorre el territorio. Cada ubicación lleva etiquetas y observaciones. La app funciona sin internet y permite compartir por WhatsApp.

- La primera vez la app pide **tu nombre** y el territorio. El nombre es obligatorio: va en cada lugar que registras y en el archivo que compartes, y tampoco se puede dejar en blanco después, en Ajustes.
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
  - **Ver casas** abre un mapa con los «No en casa» pendientes de todos los territorios guardados en el celular: de lejos, un número por territorio; de cerca, un punto por casa. Al tocar un punto se ven sus datos, un aviso si en el mapa cae en otro territorio, y el botón para ir a su territorio.

En los mapas de **No en casa** se ve el perímetro del territorio elegido, resaltado, y el de los demás en gris. Al guardar un punto que cae fuera del perímetro, la app avisa (se puede guardar igual). Los perímetros salen del mapa general de Google My Maps y se guardan en [js/perimetros-data.js](js/perimetros-data.js). Si corriges un perímetro en My Maps, actualízalos con `node tools/actualizar-perimetros.mjs`, sube `VERSION` en `sw.js` y publica.

Para marcar o desmarcar un territorio cedido, cambia la lista `CEDIDOS` en [js/territorios-data.js](js/territorios-data.js) y publica. Los enlaces de Google Maps están en el mismo archivo. Las tarjetas están en la carpeta `terr/` (`terr-1.webp` … `terr-40.webp`, y `terr-999.webp` para el mapa general). Si cambias una imagen, sube `TARJETAS_CACHE` en `js/territorios-data.js` y en `sw.js` (por ejemplo de `tarjetas-v1` a `tarjetas-v2`).

Cada tarjeta queda guardada en el celular la primera vez que se abre. Con **Descargar todas las tarjetas** se guardan las 41 de una vez (unos 4 MB) para verlas sin internet.

## Dos modos: Recorrer y Visitar

Arriba de la sección «No en casa» se elige el modo de trabajo. El modo queda guardado y cambia el estilo de toda la sección, para que no haya dudas.

- **Recorrer territorio** (azul): se recorre el territorio y se guardan las casas con el botón grande **Guardar ubicación**.
  - **Hoy:** la lista y el mapa muestran solo lo que registraste hoy (las casas nuevas y las visitas que anotaste), lo último primero. Arriba, un resumen: «Hoy: 7 casas · No en casa 5 · No atiende 2».
  - **Ver todo el territorio:** el enlace de arriba abre todas las casas, con los filtros (**Atendidos**, **Ronda cerrada**, etiquetas). **Volver a hoy** regresa.
  - En este modo no se registran visitas desde la lista: eso es del modo **Visitar**.
- **Visitar No en casa** (marrón, con fondo crema): se sale a visitar los «No en casa» pendientes.
  - **Lista:** las casas aparecen de la más cercana a la más lejana, con la distancia. Se reordenan al caminar.
  - **Registrar:** tocar una casa (en la lista o en el mapa) abre directamente **Registrar visita**.
  - **Avance:** las casas visitadas hoy bajan a **Visitadas hoy** y una barra muestra cuántas faltan.
  - **Casa nueva:** el botón para guardar una ubicación queda chico (**Nueva**).

## Visitas a los «No en casa»

Cada «No en casa» guarda un historial de visitas. La primera visita es el propio registro.

- **Registrar visita** (en el modo **Visitar**, o en «Visitas» al editar una casa): se elige **Sigue no en casa**, **Atendió** o **Quiere estudio**, con un comentario opcional.
  - **Sigue no en casa:** la casa sigue pendiente.
  - **Atendió:** cierra el historial. La casa sale de la lista y se ve con el filtro **Atendidos**.
  - **Quiere estudio:** cierra el historial y la casa pasa a la etiqueta «Quiere estudio».
- Al guardar una casa nueva a menos de 20 m de una casa ya registrada (con cualquier etiqueta), la app avisa **Esta casa ya está registrada** y muestra hasta 3 casas cercanas, con la distancia.
  - **Es esta casa: anotar la visita:** no se crea otro punto; se anota en esa casa según la etiqueta elegida:
    - «No en casa» → visita **Sigue no en casa**.
    - «Quiere estudio» → visita **Quiere estudio**.
    - «No atiende» → visita **Atendió**, y la casa queda con la etiqueta «No atiende».
    - Otra etiqueta → se suma a la casa, sin visita (el botón dice **sumar la etiqueta**).
  - **Es otra casa: guardar nueva:** se crea otro punto.
  - Las casas que registraste tú mismo hoy no cuentan para esta pregunta (son las vecinas que vas marcando al recorrer).
- En **Ajustes → Casas repetidas** se revisan los pares de casas que están a menos de 20 m una de otra. Se pueden **unir** (queda la marcada primero, con todas las visitas) o marcar como **distintas**.
- Las visitas nunca se modifican ni se borran: al combinar archivos se suman. Eliminar una ubicación o unir dos casas deja una marca (baja) que viaja en el archivo, para que también se quite en los otros celulares.

### Ronda del territorio

Cuando el territorio se terminó de trabajar, el encargado va a **Ajustes → Ronda del territorio → Cerrar la ronda**. Los «No en casa» que siguen pendientes pasan al historial con el estado **Ronda cerrada**: ya no aparecen para visitar y en **Ver todo el territorio** se ven solo con el filtro **Ronda cerrada**.

En la ronda siguiente, si se vuelve a registrar «No en casa» en una de esas casas, la app avisa **Esta casa ya está registrada**. Con **Es esta casa**, la casa vuelve a estar pendiente y conserva todo su historial.

El cierre se guarda como una visita más de cada casa, así que viaja en el archivo del territorio. Una visita registrada antes del cierre, en un celular que todavía no lo había recibido, no reabre la casa.

### Circuito con el encargado de territorios

1. Los publicadores registran los «No en casa» (modo **Recorrer territorio**) y envían el **archivo** del territorio al encargado.
2. El encargado importa los archivos: se combinan por id. Cada lugar lleva su número de territorio, así que los territorios no se mezclan. Importar dos veces el mismo archivo no duplica nada. Al terminar se ve todo junto: lo que ya estaba y lo que llegó. Si hay casas que en el mapa caen dentro de otro territorio (quien las marcó tenía elegido otro número), la app pregunta si las pasa a ese territorio. Si una casa del archivo está a menos de 20 m de otra que ya estaba, marcada por otra persona, la app pregunta **¿Es la misma casa?**: se pueden **combinar** (queda una, con las visitas de las dos) o marcar como **distintas**.
3. El encargado revisa **Casas repetidas** y envía el archivo del territorio a quienes van a hacer las visitas.
4. Ellos registran las visitas (modo **Visitar**) y devuelven el archivo al encargado, que lo vuelve a importar: se suman las visitas nuevas.
5. Cuando el territorio se termina, el encargado **cierra la ronda** y envía el archivo para que el cierre llegue a todos.

El archivo siempre lleva el territorio completo, con las casas atendidas, el historial y las bajas, aunque haya un filtro elegido. El mensaje de WhatsApp sí respeta lo que se ve: en **Recorrer territorio** lleva solo lo de hoy (o, en **Ver todo el territorio**, lo que deja el filtro), sin las casas atendidas ni las de una ronda cerrada. En el modo **Visitar**, lleva solo las casas que faltan visitar.

El archivo se llama, por ejemplo, `territorio-7-2026-12-20-Nestor-oldTerr.txt`: el número de territorio, la fecha, quién lo envía y `oldTerr`. El respaldo y el CSV llevan el mismo final (`respaldo-ubicaciones-2026-12-20-Nestor-oldTerr.txt`, `ubicaciones-2026-12-20-Nestor-oldTerr.csv`). La app [Territorio Nuevo](https://nestornjrz.github.io/NewTerritorio/) arma los nombres igual, así que el sufijo sirve para no confundirlos en WhatsApp. Si aquí se importa un archivo de esa app, la app avisa y no lo lee.

El archivo está en la versión 3 (con los cierres de ronda). Todos deben tener la app actualizada: una app vieja no puede leer el archivo nuevo y pide actualizar.

## Publicar en GitHub Pages

1. Sube el código a la rama `main` del repositorio.
2. En GitHub, ve a **Settings → Pages**.
3. En *Source* elige **Deploy from a branch**, luego la rama **main** y la carpeta **/ (root)**. Guarda.
4. En uno o dos minutos la app queda disponible en `https://<usuario>.github.io/<repositorio>/`.

## Instalar en el celular

- **Android (Chrome):** abre el enlace y toca **Instalar**. Si no aparece, usa el menú ⋮ → *Agregar a la pantalla principal*.
- **iPhone (Safari):** abre el enlace, toca **Compartir** (si no lo ves, está dentro de los tres puntos •••) y luego **Agregar a inicio**.

## Recibir un archivo por WhatsApp

- **Android (app instalada):** en WhatsApp mantén presionado el archivo, toca **Compartir** y elige **Territorio**. La app se abre e importa las ubicaciones.
- **iPhone:** en WhatsApp abre el archivo, toca Compartir → **Guardar en Archivos**. Luego, en la app: Ajustes → **Importar archivo**.

## Analizar en Excel o Power BI

En la app: **Ajustes → Exportar CSV**. Se genera `ubicaciones-AAAA-MM-DD-TuNombre-oldTerr.csv` con todos los territorios: una fila por lugar y una columna **Sí/No** por cada etiqueta. También trae dirección, observaciones, estado de las visitas (Pendiente, Atendió, Quiere estudio, Ronda cerrada), cantidad de visitas, fecha de la última, historial, latitud, longitud, precisión, quién lo registró, fecha, enlace de Google Maps e ID. Los lugares eliminados no aparecen.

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
- El mapa de **No en casa** tiene un botón de **pantalla completa** (debajo del + y −): esconde las barras y deja el mapa con el botón de guardar. Se sale con el mismo botón o con «atrás» en Android.
- Los mapas tienen tres fondos arriba a la derecha: **Calles**, **Satélite** y **Blanco** (sin imágenes, solo los perímetros; funciona sin internet). La elección vale para todos los mapas y se recuerda.
- La vista satelital es de MapTiler (plan gratis, cupo mensual). La clave está en [js/map.js](js/map.js) y en [cloud.maptiler.com](https://cloud.maptiler.com/account/keys/) está limitada al dominio del sitio. El consumo se ve en **Analytics**.
- En iPhone, Safari puede borrar los datos de una app que no se abre por varias semanas. Conviene compartir el territorio pronto o crear un respaldo (Ajustes → Crear respaldo).
- Leaflet 1.9.4 (`vendor/leaflet`) y qrcode-generator 1.4.4 (`vendor/qrcode`, licencia MIT) están incluidos para que funcionen sin conexión.
