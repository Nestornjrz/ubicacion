// "Ver casas" (sección Territorios): mapa a pantalla completa con los «No en casa» pendientes de todos
// los territorios guardados en el celular. De lejos, un número por territorio; de cerca, un punto por casa.
import { LIMITE, PERIMETROS, centro } from './perimetros.js';
import { fondoMapa, perimetrosLayer, perimetroBounds, placeMarker } from './map.js';
import { pendientesPorTerritorio } from './visitas.js';

const L = window.L;
const $ = (sel) => document.querySelector(sel);
const ZOOM_CASAS = 15;
const COLOR_PENDIENTE = '#d98b00'; // el de la etiqueta «No en casa»
const PUNTO_NORMAL = { color: '#ffffff', weight: 2.5 };
const PUNTO_TOCADO = { color: '#1c2630', weight: 4 };

// Lo que el mapa necesita de "No en casa" (los pone app.js).
let app = {
  pendientes: () => [],
  fichaCasa: () => '',
  irACasa: () => {},
  avisar: () => {},
};
let mapa = null;
let capa = null;
let casas = [];
let tocada = '';        // id de la casa cuyos datos se ven abajo
let puntos = new Map(); // id de la casa → su punto en el mapa

// Dónde va el número de un territorio: su centro o, si no tiene perímetro, el medio de sus casas.
function lugarDelNumero(t) {
  const c = centro(t);
  if (c) return c;
  const suyas = casas.filter((p) => p.territory === t);
  return [suyas.reduce((s, p) => s + p.lat, 0) / suyas.length, suyas.reduce((s, p) => s + p.lng, 0) / suyas.length];
}

function pintar() {
  capa?.remove();
  capa = L.layerGroup();
  puntos = new Map();
  if (mapa.getZoom() >= ZOOM_CASAS) {
    for (const p of casas) {
      const punto = placeMarker(p.lat, p.lng, COLOR_PENDIENTE).on('click', () => tocar(p.id)).addTo(capa);
      if (p.id === tocada) punto.setStyle(PUNTO_TOCADO);
      puntos.set(p.id, punto);
    }
  } else {
    for (const [t, n] of pendientesPorTerritorio(casas)) {
      const texto = `Territorio ${t}: ${n} «No en casa» ${n === 1 ? 'pendiente' : 'pendientes'}`;
      L.marker(lugarDelNumero(t), {
        title: texto, alt: texto,
        icon: L.divIcon({ className: 'terr-casas', html: `<span>${n}</span>`, iconSize: [32, 32] }),
      }).on('click', () => acercarA(t)).addTo(capa);
    }
  }
  capa.addTo(mapa);
}

function acercarA(t) {
  const suyas = casas.filter((p) => p.territory === t).map((p) => [p.lat, p.lng]);
  const zona = perimetroBounds(t) || L.latLngBounds(suyas);
  for (const p of suyas) zona.extend(p);
  const zoom = Math.min(18, mapa.getBoundsZoom(zona, false, L.point(60, 60)));
  // Siempre lo bastante cerca para ver los puntos. Si no entra todo, se centra en sus casas.
  if (zoom >= ZOOM_CASAS) mapa.setView(zona.getCenter(), zoom);
  else mapa.setView(L.latLngBounds(suyas).getCenter(), ZOOM_CASAS);
}

function verTodos() {
  const zona = L.latLngBounds(LIMITE || Object.values(PERIMETROS).flat());
  for (const p of casas) zona.extend([p.lat, p.lng]);
  mapa.fitBounds(zona, { padding: [16, 16] });
}

function soltar() {
  puntos.get(tocada)?.setStyle(PUNTO_NORMAL);
  tocada = '';
  $('#casasFicha').hidden = true;
}

// Los datos van en una tarjeta abajo: en un globo los taparían los botones del mapa.
function tocar(id) {
  soltar();
  const ficha = app.fichaCasa(id);
  if (!ficha) return;
  tocada = id;
  $('#casasFicha').innerHTML = ficha;
  $('#casasFicha').hidden = false;
  const punto = puntos.get(id);
  punto?.setStyle(PUNTO_TOCADO).bringToFront();
  if (punto) mapa.panInside(punto.getLatLng(), { paddingTopLeft: [40, 40], paddingBottomRight: [40, $('#casasFicha').offsetHeight + 60] });
}

const ICONO_TODOS = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
function controlTodos() {
  const Control = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      const btn = L.DomUtil.create('button', 'map-btn');
      btn.type = 'button';
      btn.title = 'Ver todos los territorios';
      btn.setAttribute('aria-label', 'Ver todos los territorios');
      btn.innerHTML = ICONO_TODOS;
      L.DomEvent.disableClickPropagation(btn);
      L.DomEvent.on(btn, 'click', (e) => {
        L.DomEvent.preventDefault(e);
        soltar();
        verTodos();
      });
      return btn;
    },
  });
  return new Control();
}

function crearMapa() {
  mapa = L.map('casasMap', { zoomControl: true, zoomSnap: 0.25 });
  fondoMapa(mapa, (m) => app.avisar(m));
  controlTodos().addTo(mapa);
  verTodos();
  perimetrosLayer(mapa, '');
  let cerca = null;
  mapa.on('zoomend', () => {
    const ahora = mapa.getZoom() >= ZOOM_CASAS;
    if (ahora !== cerca) pintar(); // solo al pasar de números a puntos, o al revés
    cerca = ahora;
  });
}

function abrir() {
  casas = app.pendientes();
  if (!casas.length) {
    app.avisar('No hay «No en casa» pendientes guardados en este celular.');
    return;
  }
  const t = pendientesPorTerritorio(casas).size;
  const n = casas.length;
  $('#casasResumen').textContent = `${n} «No en casa» ${n === 1 ? 'pendiente' : 'pendientes'} en ${t} ${t === 1 ? 'territorio' : 'territorios'}`;
  soltar();
  $('#casasDialog').showModal();
  // El botón "atrás" del celular cierra el mapa en vez de salir de la app.
  history.pushState({ casas: true }, '');
  if (!mapa) crearMapa();
  requestAnimationFrame(() => {
    mapa.invalidateSize();
    verTodos();
    pintar();
  });
}

// Cierra el mapa y después hace `luego`, cuando el historial ya volvió a su lugar.
function cerrar(luego) {
  if (history.state?.casas) {
    if (luego) window.addEventListener('popstate', luego, { once: true });
    history.back();
    return;
  }
  $('#casasDialog').close();
  luego?.();
}

export function initCasas(funciones) {
  app = { ...app, ...funciones };
  const dlg = $('#casasDialog');
  $('#verCasasBtn').addEventListener('click', abrir);
  $('#casasCloseBtn').addEventListener('click', () => cerrar());
  $('#casasFicha').addEventListener('click', (e) => {
    const casa = e.target.closest('[data-ir-casa]');
    if (casa) cerrar(() => app.irACasa(casa.dataset.irCasa));
    else if (e.target.closest('[data-cerrar-casa]')) soltar();
  });
  window.addEventListener('popstate', () => {
    if (dlg.open && !history.state?.casas) dlg.close();
  });
  dlg.addEventListener('close', () => {
    if (history.state?.casas) history.back(); // se cerró con Escape
  });
  // Si la app se recargó con el mapa abierto, quita ese paso del historial.
  if (history.state?.casas) history.replaceState(null, '');
}
