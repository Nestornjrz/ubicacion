// Utilidades de mapa (Leaflet se carga como script global: window.L).

import { PERIMETROS, LIMITE } from './perimetros.js';

const L = window.L;

// Vista satelital de MapTiler. La clave se crea gratis en https://cloud.maptiler.com/account/keys/
// y conviene limitarla al dominio del sitio ("Allowed HTTP origins"). Sin clave no aparece el botón.
const MAPTILER_KEY = '38T9nxO6mYIoKdMN4Tc9';
const SATELITE_URL = `https://api.maptiler.com/maps/hybrid-v4/{z}/{x}/{y}.jpg?key=${MAPTILER_KEY}`;
const PREF_FONDO = 'fondoMapa';
const EVENTO_FONDO = 'fondomapa';

function callesLayer() {
  return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    // Pedimos las imágenes con CORS para que el service worker pueda guardarlas
    // y el mapa de las zonas ya vistas funcione sin internet.
    crossOrigin: true,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  });
}

// Imágenes de 512 px: llenan la pantalla con menos pedidos y así rinde más el cupo gratis.
// No se guardan para usar sin internet.
function sateliteLayer() {
  return L.tileLayer(SATELITE_URL, {
    tileSize: 512,
    zoomOffset: -1,
    minZoom: 1,
    maxZoom: 19,
    crossOrigin: true,
    attribution: '<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener">&copy; MapTiler</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">&copy; OpenStreetMap</a>',
  });
}

function logoMapTiler() {
  const Control = L.Control.extend({
    options: { position: 'bottomleft' },
    onAdd() {
      const a = L.DomUtil.create('a', 'maptiler-logo');
      a.href = 'https://www.maptiler.com';
      a.target = '_blank';
      a.rel = 'noopener';
      a.innerHTML = '<img src="https://api.maptiler.com/resources/logo.svg" alt="MapTiler">';
      L.DomEvent.disableClickPropagation(a);
      return a;
    },
  });
  return new Control();
}

// Fondo blanco: sin imágenes, solo las divisiones. Funciona también sin internet.
function blancoLayer() {
  return L.layerGroup();
}

const FONDOS = [
  { id: 'calles', texto: 'Calles', aria: 'Ver el mapa de calles' },
  { id: 'satelite', texto: 'Satélite', aria: 'Ver la vista satelital' },
  { id: 'blanco', texto: 'Blanco', aria: 'Ver solo las divisiones, sobre fondo blanco' },
];

const fondoGuardado = () => {
  const f = localStorage.getItem(PREF_FONDO);
  if (f === 'satelite' && MAPTILER_KEY) return 'satelite';
  return f === 'blanco' ? 'blanco' : 'calles';
};

// La elección vale para todos los mapas de la app.
function elegirFondo(fondo) {
  localStorage.setItem(PREF_FONDO, fondo);
  window.dispatchEvent(new CustomEvent(EVENTO_FONDO));
}

// Antes de usar la vista satelital se prueba una imagen: sin internet, con la clave mal
// puesta o con el cupo del mes agotado, MapTiler no la entrega. Devuelve el aviso, o null.
let sateliteFunciona = false;
async function probarSatelite() {
  if (sateliteFunciona) return null;
  let res;
  try {
    res = await fetch(SATELITE_URL.replace('{z}/{x}/{y}', '0/0/0'), { cache: 'no-store' });
  } catch {
    return 'Sin internet: la vista satelital no está disponible.';
  }
  if (!res.ok) {
    return 'La vista satelital no está disponible: MapTiler no la entregó (clave no válida o se acabó el cupo gratis del mes).';
  }
  sateliteFunciona = true;
  return null;
}

// Fondo del mapa (calles, satélite o blanco) con botones para cambiarlo. Satélite solo si hay clave de MapTiler.
// Devuelve verSatelite(), que muestra el satélite solo en este mapa y sin recordarlo
// (para revisar el pin), y restaurar(), que vuelve al fondo elegido por el publicador.
export function fondoMapa(map, avisar) {
  const capas = { calles: callesLayer(), satelite: MAPTILER_KEY ? sateliteLayer() : null, blanco: blancoLayer() };
  const logo = logoMapTiler();
  let actual = null;
  let botones = null;

  const poner = (fondo) => {
    if (fondo === actual) return;
    if (actual) capas[actual].remove();
    capas[fondo].addTo(map);
    actual = fondo;
    const satelite = fondo === 'satelite';
    map.getContainer().classList.toggle('mapa-satelite', satelite);
    map.getContainer().classList.toggle('mapa-blanco', fondo === 'blanco');
    if (satelite) logo.addTo(map);
    else logo.remove();
    botones?.querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.fondo === fondo));
    });
  };

  const volverACalles = (aviso) => {
    elegirFondo('calles');
    if (aviso) avisar(aviso);
  };

  const usarSatelite = async () => {
    elegirFondo('satelite');
    const aviso = await probarSatelite();
    if (aviso && actual === 'satelite') volverACalles(aviso);
  };

  const controles = {
    async verSatelite() {
      if (!capas.satelite || actual === 'satelite') return;
      poner('satelite');
      const aviso = await probarSatelite();
      if (aviso && actual === 'satelite') {
        poner('calles');
        avisar(aviso);
      }
    },
    restaurar() {
      poner(fondoGuardado());
    },
  };

  const Control = L.Control.extend({
    options: { position: 'topright' },
    onAdd() {
      botones = L.DomUtil.create('div', 'map-fondos');
      botones.setAttribute('role', 'group');
      botones.setAttribute('aria-label', 'Fondo del mapa');
      for (const f of FONDOS) {
        if (!capas[f.id]) continue;
        const b = L.DomUtil.create('button', '', botones);
        b.type = 'button';
        b.dataset.fondo = f.id;
        b.textContent = f.texto;
        b.title = f.aria;
        b.setAttribute('aria-label', f.aria);
        b.setAttribute('aria-pressed', 'false');
      }
      L.DomEvent.disableClickPropagation(botones);
      L.DomEvent.on(botones, 'click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        L.DomEvent.preventDefault(e);
        if (b.dataset.fondo === 'satelite') usarSatelite();
        else elegirFondo(b.dataset.fondo);
      });
      return botones;
    },
  });
  new Control().addTo(map);
  window.addEventListener(EVENTO_FONDO, () => poner(fondoGuardado()));

  if (!capas.satelite) {
    poner(fondoGuardado());
    return controles;
  }

  // Si se corta internet a mitad de camino, las imágenes fallan: se vuelve al mapa de calles,
  // que sí tiene guardadas las zonas ya vistas.
  let fallos = 0;
  capas.satelite.on('tileload', () => { fallos = 0; });
  capas.satelite.on('tileerror', () => {
    if (++fallos >= 4 && actual === 'satelite') {
      fallos = 0;
      sateliteFunciona = false;
      volverACalles('No se pudo cargar la vista satelital. Se volvió al mapa de calles.');
    }
  });

  poner(fondoGuardado());
  if (actual === 'satelite') usarSatelite();
  return controles;
}

export function pinIcon(color = '#1f5f8b') {
  return L.divIcon({
    className: 'pin-icon',
    html: `<span style="--pin:${color}"></span>`,
    iconSize: [30, 40],
    iconAnchor: [15, 38],
  });
}

export function placeMarker(lat, lng, color) {
  return L.circleMarker([lat, lng], {
    radius: 10,
    color: '#ffffff',
    weight: 2.5,
    fillColor: color,
    fillOpacity: 0.95,
  });
}

const ICONO_UBICACION = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="4" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

// Botón "mi ubicación" dentro del mapa. Con texto, ocupa más pero se entiende mejor.
export function locateControl(onClick, { texto = '', position = 'topright' } = {}) {
  const Control = L.Control.extend({
    options: { position },
    onAdd() {
      const btn = L.DomUtil.create('button', texto ? 'map-btn map-btn-texto map-btn-icono' : 'map-btn');
      btn.type = 'button';
      btn.title = texto || 'Mi ubicación';
      btn.setAttribute('aria-label', texto || 'Mi ubicación');
      btn.innerHTML = texto ? `${ICONO_UBICACION}<span>${texto}</span>` : ICONO_UBICACION;
      L.DomEvent.disableClickPropagation(btn);
      L.DomEvent.on(btn, 'click', (e) => {
        L.DomEvent.preventDefault(e);
        onClick();
      });
      return btn;
    },
  });
  return new Control();
}

// Perímetros de los territorios: el actual resaltado y los demás en gris, con su número.
// Van en un panel propio, debajo de los puntos, y no reciben toques (así se puede marcar
// el punto en el mapa del formulario).
const ZOOM_ETIQUETAS = 14;

export function perimetrosLayer(map, actual) {
  if (!map.getPane('perimetros')) {
    map.createPane('perimetros').style.zIndex = 350;
    const etiquetas = () => map.getContainer().classList.toggle('sin-etiquetas', map.getZoom() < ZOOM_ETIQUETAS);
    map.on('zoomend', etiquetas);
    etiquetas();
  }
  const base = { pane: 'perimetros', interactive: false };
  const capa = L.layerGroup();
  if (LIMITE) {
    L.polygon(LIMITE, { ...base, color: '#5f6b76', weight: 2, opacity: 0.8, dashArray: '6 6', fill: false }).addTo(capa);
  }
  const etiqueta = (pol, t, clase) => pol.bindTooltip(String(t), {
    permanent: true, direction: 'center', pane: 'perimetros', className: `terr-label${clase}`,
  });
  for (const [t, anillo] of Object.entries(PERIMETROS)) {
    if (t === String(actual)) continue;
    etiqueta(L.polygon(anillo, { ...base, color: '#5f6b76', weight: 1.5, opacity: 0.7, fill: false }), t, '').addTo(capa);
  }
  const propio = PERIMETROS[String(actual)];
  if (propio) {
    etiqueta(L.polygon(propio, {
      ...base, className: 'perimetro-actual', color: '#1f5f8b', weight: 3.5, opacity: 0.95, fillColor: '#1f5f8b', fillOpacity: 0.07,
    }), actual, ' actual').addTo(capa);
  }
  return capa.addTo(map);
}

export function perimetroBounds(t) {
  const anillo = PERIMETROS[String(t)];
  return anillo ? L.latLngBounds(anillo) : null;
}
