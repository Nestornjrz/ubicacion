import * as db from './db.js';
import {
  FIXED_TAGS, CUSTOM_COLORS, newId, normName, cleanText, compareTerritories,
  sortTags, placeTags, primaryTag, mapsUrl, fmtDateTime, plural,
  buildShareText, buildExport, parseImport, mergeImport, buildCsv, csvSettings, migrateRenamedTags,
  nombreArchivo, nombreArchivoTerritorio,
  fmtDiaHora, resumenVisitas, textoVisita,
} from './data.js';
import {
  NO_EN_CASA, ATENDIO, QUIERE_ESTUDIO, MISMA_CASA_M, activo, atendido, estadoVisitas, ultimaVisita,
  normalizarLugar, agregarVisita, etiquetasBloqueadas, visitasReales, posiblesDuplicados,
  unirLugares, claveParDuplicado, pendiente, rondaCerrada, visitasDelDia, cerrarRonda, ultimaRonda,
  lugaresCerca, anotarEnCasa, actividadDelDia, resultadoDeEtiquetas, repetidasAlImportar,
} from './visitas.js';
import { fondoMapa, pinIcon, placeMarker, locateControl, perimetrosLayer, perimetroBounds } from './map.js';
import { revisarPunto, enOtroTerritorio } from './perimetros.js';
import { OBJETIVO_LECTURAS, nuevaSerie, agregarLectura, promediar, distanciaM } from './gps.js';
import { initSecciones, seccionActual, mostrarSeccion } from './territorios.js';
import { initCasas } from './casas.js';
import { DISPONIBLES } from './territorios-data.js';

const L = window.L;
const $ = (sel) => document.querySelector(sel);
const NO_TAG_COLOR = '#78909c';
const ATENDIDO_COLOR = '#78909c';
const FILTER_ATENDIDOS = '__atendidos__';
const FILTER_RONDA = '__ronda__';
const HECHA_COLOR = '#9e9e9e'; // en "Visitar", las casas ya visitadas hoy
const THEME_MARCAR = '#1f5f8b';
const THEME_VISITAR = '#8a4f00'; // mismo color que la barra de arriba en el modo "Visitar"
const GOOD_ACCURACY = 15; // metros
const IDEAL_ACCURACY = 4; // metros: con más que esto, antes de guardar se pide revisar el pin en el mapa
const FILTER_NONE = '__none__';

const state = {
  places: [],
  tags: [],
  tagsById: new Map(),
  name: localStorage.getItem('publisherName') || '',
  territory: localStorage.getItem('territory') || '',
  filter: 'all',
  view: 'list',
  // "recorrer": se recorre el territorio y se registran las casas. Se ve lo registrado hoy.
  // "visitar": se sale a visitar los "No en casa" pendientes.
  modo: localStorage.getItem('modo') === 'visitar' ? 'visitar' : 'recorrer',
  verTodo: false, // en "recorrer": todo el territorio en vez de lo de hoy
  yo: null, // última posición del GPS en el modo "Visitar", para ordenar por cercanía
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

let toastTimer;
function toast(msg, ms = 2800) {
  const el = $('#toast');
  // Un diálogo modal tapa todo lo demás: el aviso debe ir dentro de él para verse.
  const openDialogs = document.querySelectorAll('dialog[open]');
  const host = openDialogs[openDialogs.length - 1] || document.body;
  if (el.parentElement !== host) host.append(el);
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

/* ---------- Datos ---------- */

async function loadData() {
  let storedTags = await db.getAll('tags');
  let places = await db.getAll('places');
  const { tagIdsToRemove, placesToPut } = migrateRenamedTags(storedTags, places);
  if (tagIdsToRemove.length) {
    await db.removeMany('tags', tagIdsToRemove);
    storedTags = storedTags.filter((t) => !tagIdsToRemove.includes(t.id));
  }
  if (placesToPut.length) {
    await db.putMany('places', placesToPut);
    places = await db.getAll('places');
  }
  // Historial de visitas: los "No en casa" que todavía no lo tienen reciben su primera visita.
  const conHistorial = [];
  places = places.map((p) => {
    const n = normalizarLugar(p);
    if (JSON.stringify(n.visits) !== JSON.stringify(p.visits) || JSON.stringify(n.tags) !== JSON.stringify(p.tags)) {
      conHistorial.push(n);
    }
    return n;
  });
  await db.putMany('places', conHistorial);
  const byId = new Map(storedTags.map((t) => [t.id, t]));
  // Las etiquetas fijas siempre existen con su nombre y color originales.
  const fixedToPut = FIXED_TAGS.filter((f) => {
    const s = byId.get(f.id);
    return !s || s.name !== f.name || s.color !== f.color || !s.fixed;
  });
  await db.putMany('tags', fixedToPut);
  for (const f of fixedToPut) byId.set(f.id, f);
  setTags([...byId.values()]);
  state.places = places;
}

function setTags(tags) {
  state.tags = sortTags(tags);
  state.tagsById = new Map(state.tags.map((t) => [t.id, t]));
}

// Los lugares dados de baja (eliminados o unidos a otra casa) se guardan para que la baja
// viaje en los archivos, pero no se muestran.
function territoryPlaces() {
  return state.places.filter((p) => p.territory === state.territory && activo(p));
}

// Todo lo del territorio, también las bajas: es lo que va en el archivo para combinar.
function territoryRecords() {
  return state.places.filter((p) => p.territory === state.territory);
}

function placeById(id) {
  return state.places.find((p) => p.id === id);
}

// Historial cerrado: atendida, o pendiente cuando se cerró la ronda.
function cerrado(p) {
  return atendido(p) || rondaCerrada(p);
}

// Una casa con el historial cerrado y sin etiquetas ya no dice nada útil en la lista:
// se ve solo con el filtro "Atendidos" o "Ronda cerrada". Si le queda una etiqueta
// (por ejemplo "No atiende"), se sigue viendo.
function oculto(p) {
  return cerrado(p) && !placeTags(p, state.tagsById).length;
}

// "Ver todo el territorio" (modo "Recorrer territorio"), con el filtro elegido.
function visiblePlaces() {
  const list = territoryPlaces();
  if (state.filter === FILTER_ATENDIDOS) return list.filter(atendido);
  if (state.filter === FILTER_RONDA) return list.filter(rondaCerrada);
  if (state.filter === 'all') return list.filter((p) => !oculto(p));
  if (state.filter === FILTER_NONE) return list.filter((p) => !oculto(p) && !placeTags(p, state.tagsById).length);
  return list.filter((p) => (p.tags || []).includes(state.filter));
}

// Modo "Recorrer territorio": lo que registraste hoy (casas nuevas y visitas a casas que ya estaban).
function hoyDeRecorrido() {
  return actividadDelDia(territoryPlaces(), state.name);
}

// Modo "Visitar": los "No en casa" pendientes (los más cercanos primero) y las casas ya visitadas hoy.
function listaVisitar() {
  const now = new Date();
  const porVisitar = [];
  const visitadasHoy = [];
  for (const p of territoryPlaces()) {
    if (visitasDelDia(p, now).length) visitadasHoy.push(p);
    else if (pendiente(p)) porVisitar.push(p);
  }
  const dist = (p) => (state.yo ? distanciaM(state.yo, p) : 0);
  porVisitar.sort((a, b) => dist(a) - dist(b) || String(a.createdAt).localeCompare(String(b.createdAt)));
  visitadasHoy.sort((a, b) => String(ultimaVisita(b).at).localeCompare(String(ultimaVisita(a).at)));
  return { porVisitar, visitadasHoy };
}

function fmtDistancia(m) {
  if (m < 1000) return `a ${m < 50 ? Math.max(1, Math.round(m)) : Math.round(m / 10) * 10} m`;
  return `a ${(m / 1000).toFixed(1).replace('.', ',')} km`;
}

function placeCounts() {
  const counts = new Map();
  for (const p of state.places) if (activo(p)) counts.set(p.territory, (counts.get(p.territory) || 0) + 1);
  return counts;
}

// Guarda lugares en la base y en memoria.
async function putPlaces(records) {
  await db.putMany('places', records);
  const byId = new Map(state.places.map((p) => [p.id, p]));
  for (const r of records) byId.set(r.id, r);
  state.places = [...byId.values()];
}

function setTerritory(t) {
  state.territory = t;
  state.filter = 'all';
  state.verTodo = false;
  localStorage.setItem('territory', t);
  mapNeedsFit = true;
  render();
}

function setName(name) {
  state.name = name;
  localStorage.setItem('publisherName', name);
}

let persistAsked = false;
async function askPersist() {
  if (persistAsked || !navigator.storage?.persist) return;
  persistAsked = true;
  try {
    await navigator.storage.persist();
  } catch { /* sin soporte */ }
  renderStorageInfo();
}

/* ---------- Render ---------- */

function render() {
  $('#territoryLabel').textContent = state.territory || '—';
  renderFilters();
  renderVisitBar();
  renderHoyBar();
  renderList();
  if (mainMap) renderMapMarkers();
  renderSettings();
}

function tagChip(tag, extra = '') {
  return `<span class="tag" style="--tag:${esc(tag.color)}" ${extra}>${esc(tag.name)}</span>`;
}

function renderFilters() {
  const bar = $('#filterBar');
  const all = territoryPlaces();
  const list = all.filter((p) => !oculto(p));
  const atendidos = all.filter(atendido).length;
  const rondas = all.filter(rondaCerrada).length;
  const counts = new Map();
  let none = 0;
  for (const p of all) {
    const tags = placeTags(p, state.tagsById);
    if (!tags.length && !oculto(p)) none++;
    for (const t of tags) counts.set(t.id, (counts.get(t.id) || 0) + 1);
  }
  const especiales = ['all', FILTER_NONE, FILTER_ATENDIDOS, FILTER_RONDA];
  if (!especiales.includes(state.filter) && !state.tagsById.has(state.filter)) {
    state.filter = 'all';
  }
  const chip = (id, label, n, color) => `
    <button type="button" class="chip ${state.filter === id ? 'active' : ''}" data-filter="${esc(id)}"
      ${color ? `style="--tag:${esc(color)}"` : ''} aria-pressed="${state.filter === id}">
      ${color ? '<i class="dot"></i>' : ''}${esc(label)} <b>${n}</b>
    </button>`;
  let html = chip('all', 'Todas', list.length);
  for (const t of state.tags) {
    if (counts.has(t.id) || t.fixed || state.filter === t.id) html += chip(t.id, t.name, counts.get(t.id) || 0, t.color);
  }
  if (none) html += chip(FILTER_NONE, 'Sin etiqueta', none, NO_TAG_COLOR);
  if (atendidos || state.filter === FILTER_ATENDIDOS) html += chip(FILTER_ATENDIDOS, 'Atendidos', atendidos, ATENDIDO_COLOR);
  if (rondas || state.filter === FILTER_RONDA) html += chip(FILTER_RONDA, 'Ronda cerrada', rondas, ATENDIDO_COLOR);
  bar.innerHTML = html;
}

// Modo "Visitar": cuántas casas se visitaron hoy de las que había que visitar.
function renderVisitBar() {
  if (state.modo !== 'visitar') return;
  const { porVisitar, visitadasHoy } = listaVisitar();
  const total = porVisitar.length + visitadasHoy.length;
  $('#visitBarText').innerHTML = total
    ? `Visitadas hoy: <b>${visitadasHoy.length}</b> de <b>${total}</b>`
    : 'No hay «No en casa» pendientes';
  $('#visitBarSub').textContent = !total ? '' : porVisitar.length ? `Faltan ${porVisitar.length}` : '¡Completo!';
  $('#visitBarFill').style.width = `${total ? Math.round((visitadasHoy.length / total) * 100) : 0}%`;
}

// Línea con el estado del historial, para la lista y el mapa.
function visitsLineHtml(p) {
  const estado = estadoVisitas(p);
  if (!estado) return '';
  const u = ultimaVisita(p);
  const nota = u.notes ? ` · “${esc(u.notes)}”` : '';
  return `<div class="place-visits visits-${estado}">${esc(resumenVisitas(p))}${nota}</div>`;
}

function placeColor(p) {
  return (primaryTag(p, state.tagsById) || { color: cerrado(p) ? ATENDIDO_COLOR : NO_TAG_COLOR }).color;
}

// Etiqueta gris para una casa con el historial cerrado que ya no lleva etiquetas.
function estadoChipHtml(p) {
  if (atendido(p)) return '<span class="tag tag-none">Atendió</span>';
  if (rondaCerrada(p)) return '<span class="tag tag-none">Ronda cerrada</span>';
  return '';
}

function tagsHtml(p) {
  const tags = placeTags(p, state.tagsById);
  if (tags.length) return tags.map((t) => tagChip(t)).join('');
  return estadoChipHtml(p) || '<span class="tag tag-none">Sin etiqueta</span>';
}

function placeSideHtml(p) {
  return `
    <div class="place-side">
      <button type="button" class="place-map-btn" data-show="${esc(p.id)}" aria-label="Ver en el mapa">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zm0 0v14m6-12v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>
        Mapa
      </button>
      <a class="place-map-btn" href="${mapsUrl(p.lat, p.lng)}" target="_blank" rel="noopener" aria-label="Abrir en Google Maps">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" fill="currentColor"/></svg>
        Google Maps
      </a>
    </div>`;
}

function setEmpty(title, html) {
  $('#emptyTitle').textContent = title;
  $('#emptyText').innerHTML = html;
}

function fmtHora(value) {
  return new Date(value).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
}

// Modo "Recorrer territorio": arriba, el resumen de hoy y el enlace a todo el territorio (o de vuelta).
function renderHoyBar() {
  if (state.modo !== 'recorrer') return;
  if (state.verTodo) {
    $('#hoyBarText').innerHTML = '<b>Todo el territorio</b>';
    $('#hoyBarSub').textContent = plural(territoryPlaces().length, 'lugar', 'lugares');
    $('#verTodoBtn').textContent = 'Volver a hoy';
    return;
  }
  const hoy = hoyDeRecorrido();
  const counts = new Map();
  for (const { place } of hoy) for (const t of placeTags(place, state.tagsById)) counts.set(t.id, (counts.get(t.id) || 0) + 1);
  $('#hoyBarText').innerHTML = `Hoy: <b>${hoy.length}</b> ${hoy.length === 1 ? 'casa' : 'casas'}`;
  $('#hoyBarSub').textContent = state.tags.filter((t) => counts.has(t.id)).map((t) => `${t.name} ${counts.get(t.id)}`).join(' · ');
  $('#verTodoBtn').textContent = 'Ver todo el territorio';
}

function setVerTodo(verTodo) {
  state.verTodo = verTodo;
  state.filter = 'all';
  mapNeedsFit = true;
  updateBars();
  render();
  $('#view-list').scrollTop = 0;
}

function renderList() {
  if (state.modo === 'visitar') {
    renderVisitList();
    return;
  }
  if (!state.verTodo) {
    renderHoyList();
    return;
  }
  const places = visiblePlaces().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const total = territoryPlaces().length;
  $('#emptyState').hidden = places.length > 0;
  setEmpty('Todavía no hay ubicaciones aquí', 'Toca <strong>Guardar ubicación</strong> cuando estés frente a la casa.');
  $('#listSummary').textContent = total
    ? (places.length === total ? plural(total, 'lugar', 'lugares') : `${places.length} de ${total} lugares`)
    : '';
  $('#placeList').innerHTML = places.map((p) => `
      <li class="place" style="--tag:${esc(placeColor(p))}">
        <button type="button" class="place-main" data-edit="${esc(p.id)}">
          <div class="tags">${tagsHtml(p)}</div>
          <div class="place-address">${p.address ? esc(p.address) : '<span class="muted">Sin dirección</span>'}</div>
          ${p.notes ? `<div class="place-notes">${esc(p.notes)}</div>` : ''}
          ${visitsLineHtml(p)}
          <div class="place-meta">${esc(p.createdBy || 'Sin nombre')} · ${fmtDateTime(p.createdAt)}${accuracyText(p)}</div>
        </button>
        ${placeSideHtml(p)}
      </li>`).join('');
}

// Lo registrado hoy, lo último primero. Sin historial ni botones de visita: solo lo de hoy.
function renderHoyList() {
  const hoy = hoyDeRecorrido();
  $('#emptyState').hidden = hoy.length > 0;
  setEmpty('Hoy todavía no registraste casas',
    'Toca <strong>Guardar ubicación</strong> cuando estés frente a la casa. Lo que registres hoy aparece aquí.');
  $('#listSummary').textContent = hoy.length ? 'Lo último primero.' : '';
  $('#placeList').innerHTML = hoy.map(({ place: p, registrada, visitas }) => `
      <li class="place" style="--tag:${esc(placeColor(p))}">
        <button type="button" class="place-main" data-edit="${esc(p.id)}">
          <div class="tags">${tagsHtml(p)}${registrada ? '' : '<span class="tag tag-ya">Ya estaba registrada</span>'}</div>
          <div class="place-address">${p.address ? esc(p.address) : '<span class="muted">Sin dirección</span>'}</div>
          ${p.notes ? `<div class="place-notes">${esc(p.notes)}</div>` : ''}
          ${registrada ? '' : visitsLineHtml(p)}
          <div class="place-meta">${registrada
            ? `Registrada a las ${fmtHora(p.createdAt)}${accuracyText(p)}`
            : `Visita anotada a las ${fmtHora(visitas.at(-1).at)}`}</div>
        </button>
        ${placeSideHtml(p)}
      </li>`).join('');
}

// Modo "Visitar": tocar una casa abre el registro de la visita.
function renderVisitList() {
  const { porVisitar, visitadasHoy } = listaVisitar();
  const total = porVisitar.length + visitadasHoy.length;
  $('#emptyState').hidden = total > 0;
  setEmpty('No hay «No en casa» pendientes', 'En este territorio no queda ninguna casa por visitar.');
  $('#listSummary').textContent = !porVisitar.length ? ''
    : state.yo ? 'De la más cercana a la más lejana. Toca una casa para registrar la visita.'
      : 'Buscando tu ubicación para ordenarlas por cercanía…';
  const item = (p, porVisitarla) => `
      <li class="place ${porVisitarla ? '' : 'place-hecha'}" style="--tag:${esc(porVisitarla ? placeColor(p) : HECHA_COLOR)}">
        <button type="button" class="place-main" data-visit="${esc(p.id)}">
          <div class="tags">${state.yo ? `<span class="place-dist">${fmtDistancia(distanciaM(state.yo, p))}</span>` : ''}${tagsHtml(p)}</div>
          <div class="place-address">${p.address ? esc(p.address) : '<span class="muted">Sin dirección</span>'}</div>
          ${p.notes ? `<div class="place-notes">${esc(p.notes)}</div>` : ''}
          ${visitsLineHtml(p)}
        </button>
        ${placeSideHtml(p)}
        ${porVisitarla ? `<button type="button" class="place-visit-btn" data-visit="${esc(p.id)}">+ Registrar visita</button>` : ''}
      </li>`;
  let html = porVisitar.map((p) => item(p, true)).join('');
  if (!porVisitar.length && visitadasHoy.length) {
    html += '<li class="list-done">¡Listo! Ya pasaste por todas las casas pendientes.</li>';
  }
  if (visitadasHoy.length) {
    html += `<li class="list-header">Visitadas hoy (${visitadasHoy.length})</li>${visitadasHoy.map((p) => item(p, false)).join('')}`;
  }
  $('#placeList').innerHTML = html;
}

function accuracyText(p) {
  if (p.manual) return ' · ajustada a mano';
  if (p.accuracy == null) return '';
  return ` · ±${Math.round(p.accuracy)} m`;
}

function renderSettings() {
  const nameInput = $('#nameInput');
  if (document.activeElement !== nameInput) nameInput.value = state.name;
  $('#tagList').innerHTML = state.tags.map((t) => `
    <li>
      ${tagChip(t)}
      ${t.fixed
        ? '<span class="muted small">Fija</span>'
        : `<button type="button" class="btn btn-small btn-danger-text" data-delete-tag="${esc(t.id)}">Eliminar</button>`}
    </li>`).join('');
  renderDupButton();
  renderRonda();
  const n = territoryPlaces().length;
  const delBtn = $('#deleteTerritoryBtn');
  delBtn.textContent = state.territory ? `Borrar territorio ${state.territory} (${plural(n, 'lugar', 'lugares')})` : 'Borrar territorio';
  // Un territorio disponible sin lugares no tiene nada que borrar.
  delBtn.disabled = !state.territory || (!n && DISPONIBLES.includes(state.territory));
}

async function renderStorageInfo() {
  let txt = `${plural(state.places.filter(activo).length, 'ubicación guardada', 'ubicaciones guardadas')} en este celular.`;
  try {
    if (navigator.storage?.persisted && await navigator.storage.persisted()) {
      txt += ' Almacenamiento protegido.';
    }
  } catch { /* sin soporte */ }
  $('#storageInfo').textContent = txt;
}

/* ---------- Vistas ---------- */

function switchView(view) {
  if (view !== 'map') pantallaCompleta(false);
  state.view = view;
  for (const tab of document.querySelectorAll('.tab')) {
    tab.setAttribute('aria-selected', String(tab.dataset.view === view));
  }
  for (const v of ['list', 'map', 'settings']) $(`#view-${v}`).hidden = v !== view;
  updateBars();
  document.body.dataset.view = view;
  if (view === 'map') showMap();
  if (view === 'settings') renderStorageInfo();
  seguimiento();
}

function updateBars() {
  const visitar = state.modo === 'visitar';
  const ajustes = state.view === 'settings';
  $('#hoyBar').hidden = ajustes || visitar;
  $('#hoyBar').classList.toggle('hoy-bar-todo', state.verTodo);
  $('#filterBar').hidden = ajustes || visitar || !state.verTodo;
  $('#visitBar').hidden = ajustes || !visitar;
  $('#addBtn').hidden = ajustes;
}

/* ---------- Modo de trabajo: Recorrer / Visitar ---------- */

// El modo cambia el estilo de toda la sección "No en casa" (colores, barra de arriba, botón de
// guardar) para que no haya dudas de en qué modo se está.
function applyModo() {
  const visitar = state.modo === 'visitar';
  $('#sec-no-en-casa').classList.toggle('modo-visitar', visitar);
  document.body.dataset.modo = state.modo;
  for (const b of document.querySelectorAll('.modo-btn')) {
    b.setAttribute('aria-pressed', String(b.dataset.modo === state.modo));
  }
  $('#addBtn').setAttribute('aria-label', visitar ? 'Guardar una ubicación nueva' : 'Guardar ubicación');
  $('#addBtn .fab-text').textContent = visitar ? 'Nueva' : 'Guardar ubicación';
  updateBars();
  updateThemeColor();
}

function setModo(modo) {
  if (modo === state.modo) return;
  state.modo = modo;
  localStorage.setItem('modo', modo);
  state.filter = 'all';
  state.verTodo = false;
  mapNeedsFit = true;
  applyModo();
  render();
  seguimiento();
  $('#view-list').scrollTop = 0;
  toast(modo === 'visitar'
    ? 'Modo Visitar: los «No en casa» pendientes, de la más cercana a la más lejana'
    : 'Modo Recorrer territorio: registra las casas mientras recorres; abajo ves lo de hoy');
}

// Color de la barra del celular (Android), igual al de la barra de arriba.
function updateThemeColor() {
  const visitar = state.modo === 'visitar' && seccionActual() === 'no-en-casa';
  document.querySelector('meta[name="theme-color"]').setAttribute('content', visitar ? THEME_VISITAR : THEME_MARCAR);
}

// En el modo "Visitar" se sigue la posición para ordenar las casas por cercanía.
// Solo mientras se ve la lista o el mapa, para no gastar batería.
let seguimientoId = null;
let yoOrdenado = null; // posición con la que se ordenó la lista por última vez

function seguimiento() {
  const seguir = state.modo === 'visitar' && seccionActual() === 'no-en-casa' && state.view !== 'settings'
    && document.visibilityState === 'visible' && !!navigator.geolocation;
  if (!seguir) {
    if (seguimientoId != null) navigator.geolocation.clearWatch(seguimientoId);
    seguimientoId = null;
    return;
  }
  if (seguimientoId != null) return;
  seguimientoId = navigator.geolocation.watchPosition((pos) => {
    const { latitude: lat, longitude: lng, accuracy } = pos.coords;
    if (accuracy > 100) return; // demasiado imprecisa para decir qué casa está más cerca
    state.yo = { lat, lng, accuracy };
    if (mainMap && state.view === 'map') dibujarYo(lat, lng, accuracy);
    // La lista se reordena solo si te moviste un poco, para que no salte a cada lectura.
    if (!yoOrdenado || distanciaM(yoOrdenado, state.yo) > 10) {
      yoOrdenado = state.yo;
      if (state.modo === 'visitar') renderList();
    }
  }, () => { /* sin GPS: la lista queda por fecha */ }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
}

/* ---------- Mapa a pantalla completa ---------- */

// El mapa de "No en casa" puede ocupar toda la pantalla: se esconden las barras de arriba y la de
// abajo, y queda el botón de guardar. Se sale con el mismo botón o con "atrás" en Android.
// Siempre se empieza con el mapa normal.
const ICONO_AMPLIAR = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICONO_REDUCIR = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
let botonCompleto = null;

const enPantallaCompleta = () => document.body.classList.contains('mapa-completo');

function ponerBotonCompleto() {
  if (!botonCompleto) return;
  const activo = enPantallaCompleta();
  const texto = activo ? 'Salir de pantalla completa' : 'Pantalla completa';
  botonCompleto.innerHTML = activo ? ICONO_REDUCIR : ICONO_AMPLIAR;
  botonCompleto.title = texto;
  botonCompleto.setAttribute('aria-label', texto);
  botonCompleto.setAttribute('aria-pressed', String(activo));
}

function pantallaCompleta(activar) {
  if (activar === enPantallaCompleta()) return;
  document.body.classList.toggle('mapa-completo', activar);
  ponerBotonCompleto();
  // Una entrada en el historial para que "atrás" salga de la pantalla completa y no de la app.
  if (activar) history.pushState({ mapaCompleto: true }, '');
  else if (history.state?.mapaCompleto) history.back();
  if (mainMap) requestAnimationFrame(() => mainMap.invalidateSize());
}

window.addEventListener('popstate', () => {
  if (!history.state?.mapaCompleto) pantallaCompleta(false);
});

function controlPantallaCompleta() {
  const Control = L.Control.extend({
    options: { position: 'topleft' },
    onAdd() {
      botonCompleto = L.DomUtil.create('button', 'map-btn');
      botonCompleto.type = 'button';
      L.DomEvent.disableClickPropagation(botonCompleto);
      L.DomEvent.on(botonCompleto, 'click', (e) => {
        L.DomEvent.preventDefault(e);
        pantallaCompleta(!enPantallaCompleta());
      });
      ponerBotonCompleto();
      return botonCompleto;
    },
  });
  return new Control();
}

/* ---------- Mapa principal ---------- */

let mainMap = null;
let markersLayer = null;
let markerById = new Map();
let mapNeedsFit = true;
let meLayer = null;
let mainPerimetros = null;
let mainPerimetrosDe = null;

function showMap() {
  if (!mainMap) {
    mainMap = L.map('map', { zoomControl: true }).setView([0, 0], 2);
    markersLayer = L.featureGroup().addTo(mainMap);
    locateControl(locateMe).addTo(mainMap);
    controlPantallaCompleta().addTo(mainMap);
    fondoMapa(mainMap, toast);
    mainMap.on('popupopen', (e) => {
      const node = e.popup.getElement();
      node?.querySelector('[data-edit]')?.addEventListener('click', (ev) => {
        const place = placeById(ev.currentTarget.dataset.edit);
        if (place) openPlaceDialog(place);
      });
    });
  }
  requestAnimationFrame(() => {
    mainMap.invalidateSize();
    renderMapMarkers();
    if (state.modo === 'visitar' && state.yo) dibujarYo(state.yo.lat, state.yo.lng, state.yo.accuracy);
  });
}

function renderMapMarkers() {
  if (mainPerimetrosDe !== state.territory) {
    mainPerimetros?.remove();
    mainPerimetros = perimetrosLayer(mainMap, state.territory);
    mainPerimetrosDe = state.territory;
  }
  markersLayer.clearLayers();
  markerById = new Map();
  // En "Visitar": los pendientes y, en gris, los ya visitados hoy. Tocar uno abre el registro de la visita.
  const visitar = state.modo === 'visitar';
  const lv = visitar ? listaVisitar() : null;
  const hechas = new Set(lv ? lv.visitadasHoy.map((p) => p.id) : []);
  const places = visitar ? [...lv.visitadasHoy, ...lv.porVisitar]
    : state.verTodo ? visiblePlaces() : hoyDeRecorrido().map((x) => x.place);
  for (const p of places) {
    const m = placeMarker(p.lat, p.lng, hechas.has(p.id) ? HECHA_COLOR : placeColor(p));
    if (visitar) m.on('click', () => openVisitDialog(p.id));
    else m.bindPopup(popupHtml(p), { maxWidth: 260 });
    m.addTo(markersLayer);
    markerById.set(p.id, m);
  }
  if (mapNeedsFit && state.view === 'map') {
    // Se muestra el territorio entero y todos sus puntos.
    const zona = perimetroBounds(state.territory);
    if (zona && places.length) zona.extend(markersLayer.getBounds());
    const bounds = zona || (places.length ? markersLayer.getBounds() : null);
    if (bounds) {
      mainMap.fitBounds(bounds, { padding: [30, 30], maxZoom: 18 });
      mapNeedsFit = false;
    } else {
      locateMe(true);
    }
  }
}

function popupHtml(p) {
  return `
    <div class="popup">
      <div class="tags">${tagsHtml(p)}</div>
      ${p.address ? `<p><strong>${esc(p.address)}</strong></p>` : ''}
      ${p.notes ? `<p>${esc(p.notes)}</p>` : ''}
      ${visitsLineHtml(p)}
      <p class="muted small">${esc(p.createdBy || 'Sin nombre')} · ${fmtDateTime(p.createdAt)}</p>
      <div class="popup-actions">
        <button type="button" class="btn btn-small" data-edit="${esc(p.id)}">Editar</button>
        <a class="btn btn-small btn-outline" href="${mapsUrl(p.lat, p.lng)}" target="_blank" rel="noopener">Cómo llegar</a>
      </div>
    </div>`;
}

// Casa tocada en el mapa de Territorios ("Ver casas").
function fichaCasaHtml(id) {
  const p = placeById(id);
  if (!p) return '';
  const otro = enOtroTerritorio([p], DISPONIBLES)[0]?.a;
  return `
    <div class="terr-casa">
      <div class="terr-casa-head"><strong>Territorio ${esc(p.territory)}</strong>
        <button class="icon-btn" type="button" data-cerrar-casa aria-label="Cerrar">✕</button></div>
      ${otro ? `<p class="terr-casa-otro">En el mapa está en el territorio ${esc(otro)}</p>` : ''}
      <p>${p.address ? `<strong>${esc(p.address)}</strong>` : 'Sin dirección'}</p>
      ${p.notes ? `<p>${esc(p.notes)}</p>` : ''}
      ${visitsLineHtml(p)}
      <p class="muted small">${esc(p.createdBy || 'Sin nombre')} · ${fmtDateTime(p.createdAt)}</p>
      <button type="button" class="btn btn-wide" data-ir-casa="${esc(p.id)}">Ir al territorio ${esc(p.territory)}</button>
    </div>`;
}

// De "Ver casas" a "No en casa": abre el territorio de la casa, con ella en el mapa.
function irACasa(id) {
  const p = placeById(id);
  if (!p) return;
  if (p.territory !== state.territory) setTerritory(p.territory);
  state.filter = 'all';
  if (state.modo === 'recorrer') state.verTodo = true; // en "Hoy" solo está lo que registró uno mismo
  mostrarSeccion('no-en-casa');
  render();
  focusPlace(id);
}

function focusPlace(id) {
  switchView('map');
  const p = state.places.find((x) => x.id === id);
  if (!p) return;
  mapNeedsFit = false;
  requestAnimationFrame(() => {
    mainMap.setView([p.lat, p.lng], 18);
    markerById.get(id)?.openPopup();
  });
}

// Punto azul con la posición propia en el mapa principal.
function dibujarYo(lat, lng, accuracy) {
  if (meLayer) meLayer.remove();
  meLayer = L.layerGroup([
    L.circle([lat, lng], { radius: accuracy, color: '#1a73e8', weight: 1, fillOpacity: 0.12, interactive: false }),
    L.circleMarker([lat, lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#1a73e8', fillOpacity: 1, interactive: false }),
  ]).addTo(mainMap);
}

function locateMe(silent = false) {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition((pos) => {
    const { latitude: lat, longitude: lng, accuracy } = pos.coords;
    dibujarYo(lat, lng, accuracy);
    mainMap.setView([lat, lng], Math.max(mainMap.getZoom(), 17));
    mapNeedsFit = false;
  }, (err) => {
    if (!silent) toast(gpsErrorText(err));
  }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 });
}

/* ---------- Formulario de ubicación ---------- */

const form = {
  editing: null,
  lat: null,
  lng: null,
  accuracy: null,
  fixTime: 0,
  manual: false,
  watchId: null,
  serie: nuevaSerie(), // lecturas buenas del GPS que se promedian
  lecturas: 0, // cuántas entran en el punto actual
  revisando: false, // se está revisando el pin en el mapa antes de guardar
  paso: 1, // 1: elegir la etiqueta; 2: ubicación, dirección y observaciones
  cambiando: false, // se volvió al paso 1 con "Cambiar": se pueden marcar varias y luego "Listo"
  tags: new Set(),
};
let formMap = null;
let formFondo = null;
let formMarker = null;
let formPerimetros = null;
let formPerimetrosDe = null;
let formOtros = null; // las otras casas del territorio
let formResaltado = null; // la casa que podría ser la misma

function gpsErrorText(err) {
  if (err?.code === 1) return 'Permiso de ubicación denegado. Actívalo en los ajustes del navegador para esta página.';
  if (err?.code === 3) return 'El GPS tarda en responder. Sal a un lugar abierto y espera unos segundos.';
  return 'No se pudo obtener la ubicación. Revisa que el GPS esté encendido.';
}

function ensureFormMap() {
  if (formMap) return;
  formMap = L.map('formMap', { zoomControl: false, attributionControl: true }).setView([0, 0], 2);
  locateControl(retakeGps, { texto: 'Mi ubicación', position: 'topleft' }).addTo(formMap);
  formFondo = fondoMapa(formMap, toast);
  formOtros = L.layerGroup().addTo(formMap);
  // El mapa ocupa el espacio que dejan los campos: si cambia de tamaño, Leaflet debe saberlo.
  new ResizeObserver(() => formMap.invalidateSize()).observe($('#formMap'));
  formMarker = L.marker([0, 0], { draggable: true, icon: pinIcon(), keyboard: false });
  formMarker.on('dragend', () => {
    const ll = formMarker.getLatLng();
    setManualPosition(ll.lat, ll.lng);
  });
  formMap.on('click', (e) => setManualPosition(e.latlng.lat, e.latlng.lng));
}

// Volver a tomar la ubicación con el GPS. Se mantiene el punto actual hasta que llegue una lectura nueva.
function retakeGps() {
  form.accuracy = null;
  form.fixTime = 0;
  startGps();
}

function setManualPosition(lat, lng) {
  stopGps();
  form.lat = lat;
  form.lng = lng;
  form.manual = true;
  form.revisando = false;
  updateFormMarker(false);
  renderGpsStatus();
}

function updateFormMarker(recenter) {
  if (form.lat == null) {
    formMarker.remove();
    return;
  }
  formMarker.setLatLng([form.lat, form.lng]);
  if (!formMap.hasLayer(formMarker)) formMarker.addTo(formMap);
  if (recenter) formMap.setView([form.lat, form.lng], Math.max(formMap.getZoom(), 18));
}

// Solo se guardan ubicaciones con precisión "buena", o corregidas a mano en el mapa.
// Al editar, si no se tomó una lectura nueva, se conserva la ubicación ya guardada.
function locationIsGood() {
  if (form.lat == null) return false;
  if (form.manual) return true;
  if (form.editing && form.fixTime === 0) return true;
  return form.fixTime > 0 && form.accuracy != null && form.accuracy <= GOOD_ACCURACY;
}

// Con precisión buena pero no ideal (más de 4 m), antes de guardar se revisa en el mapa
// que el pin esté sobre la casa. Un punto ajustado a mano ya fue revisado.
function needsPinCheck() {
  if (form.manual || form.fixTime === 0) return false;
  return form.accuracy != null && form.accuracy > IDEAL_ACCURACY;
}

// Toda ubicación debe llevar al menos una etiqueta. Una casa ya atendida no lleva
// "No en casa": su estado lo da el historial de visitas.
function hasTag() {
  if ([...form.tags].some((id) => state.tagsById.has(id))) return true;
  const p = editingPlace();
  return !!p && visitasReales(p).length > 0;
}

function updateSaveButton() {
  const btn = $('#savePlaceBtn');
  const tagOk = hasTag();
  if (form.paso === 1) {
    // Al elegir por primera vez, un toque en la etiqueta ya avanza: el botón no hace falta.
    $('#placeFoot').hidden = !form.cambiando;
    btn.disabled = !tagOk;
    btn.textContent = tagOk ? 'Listo' : 'Elige una etiqueta';
    return;
  }
  $('#placeFoot').hidden = false;
  const locOk = locationIsGood();
  btn.disabled = !(locOk && tagOk);
  btn.textContent = !locOk
    ? (form.lat == null ? 'Esperando señal GPS…' : 'Esperando buena precisión…')
    : !tagOk ? 'Elige una etiqueta'
      : !needsPinCheck() ? 'Guardar'
        : form.revisando ? 'El pin está bien: guardar' : 'Revisar el pin y guardar';
}

function renderGpsStatus(errorText) {
  const el = $('#gpsStatus');
  el.className = 'gps-status';
  const waitingFix = form.watchId != null && form.fixTime === 0;
  if (form.manual) {
    el.classList.add('good');
    el.textContent = 'Ubicación ajustada a mano.';
  } else if (form.revisando) {
    el.classList.add('revisar');
    el.textContent = `Precisión ±${Math.round(form.accuracy)} m. Revisa que el pin esté sobre la casa. `
      + 'Si no lo está, arrástralo o toca la casa en el mapa.';
  } else if (!waitingFix && form.lat != null && form.fixTime === 0) {
    el.classList.add('good');
    el.textContent = 'Ubicación guardada.';
  } else if (!waitingFix && form.lat != null) {
    const acc = Math.round(form.accuracy);
    const level = acc <= GOOD_ACCURACY ? 'good' : acc <= 40 ? 'fair' : 'poor';
    el.classList.add(level);
    // Corto, para dejarle lugar al mapa: el verde y el ✓ ya dicen que la precisión es buena.
    const promedio = form.lecturas >= OBJETIVO_LECTURAS
      ? ` · Promedio de ${form.lecturas} lecturas.`
      : form.lecturas > 0
        ? ` · Promediando ${form.lecturas} de ${OBJETIVO_LECTURAS}: quédate quieto.`
        : ' (buena)';
    el.textContent = level === 'good'
      ? `Precisión ±${acc} m ✓${promedio}`
      : `Precisión ±${acc} m: todavía no es buena. Espera unos segundos al aire libre. Se puede guardar con ±${GOOD_ACCURACY} m o menos.`;
  } else if (errorText) {
    el.classList.add('poor');
    el.textContent = errorText;
  } else {
    el.classList.add('searching');
    el.textContent = 'Buscando señal GPS…';
  }
  updateSaveButton();
}

function startGps() {
  stopGps();
  form.manual = false;
  if (!navigator.geolocation) {
    renderGpsStatus('Este navegador no permite usar el GPS.');
    return;
  }
  form.serie = nuevaSerie();
  form.lecturas = 0;
  form.revisando = false;
  renderGpsStatus();
  form.watchId = navigator.geolocation.watchPosition((pos) => {
    const { latitude, longitude, accuracy } = pos.coords;
    const now = Date.now();
    if (accuracy <= GOOD_ACCURACY) {
      // Las lecturas buenas se promedian (ver js/gps.js).
      const r = agregarLectura(form.serie, { lat: latitude, lng: longitude, acc: accuracy, t: now });
      if (r !== 'descartada') {
        const p = promediar(form.serie.lecturas);
        form.lat = p.lat;
        form.lng = p.lng;
        form.accuracy = p.accuracy;
        form.lecturas = p.n;
        form.fixTime = now;
        // Solo se centra el mapa al empezar, para no moverlo a cada rato mientras se mira.
        updateFormMarker(r === 'nueva');
      }
    } else if (!form.serie.lecturas.length) {
      // Mientras no hay lecturas buenas se muestra la más precisa, renovándola si ya es vieja.
      // Una lectura mala nunca reemplaza a las buenas.
      const current = form.fixTime > 0 && form.accuracy != null ? form.accuracy : Infinity;
      if (accuracy <= current || now - form.fixTime > 15000) {
        form.lat = latitude;
        form.lng = longitude;
        form.accuracy = accuracy;
        form.lecturas = 0;
        form.fixTime = now;
        updateFormMarker(true);
      }
    }
    renderGpsStatus();
  }, (err) => {
    if (err.code === 1) {
      stopGps();
      toast(gpsErrorText(err), 6000);
    }
    if (form.fixTime === 0) renderGpsStatus(gpsErrorText(err));
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
}

function stopGps() {
  if (form.watchId != null) {
    navigator.geolocation.clearWatch(form.watchId);
    form.watchId = null;
  }
}

// Versión guardada (la más nueva) del lugar que se está editando: una visita registrada con el
// formulario abierto la cambia.
function editingPlace() {
  return form.editing ? placeById(form.editing.id) || form.editing : null;
}

function renderFormTags() {
  const bloqueadas = etiquetasBloqueadas(editingPlace());
  $('#formTags').innerHTML = state.tags.map((t) => `
    <button type="button" class="tag-pick ${form.tags.has(t.id) ? 'active' : ''}" style="--tag:${esc(t.color)}"
      data-tag="${esc(t.id)}" aria-pressed="${form.tags.has(t.id)}" ${bloqueadas.has(t.id) ? 'disabled' : ''}><i class="dot"></i>${esc(t.name)}</button>`).join('');
  $('#tagLockHint').hidden = !bloqueadas.size;
  $('#formTagSummary').innerHTML = state.tags.filter((t) => form.tags.has(t.id)).map((t) => tagChip(t)).join('')
    || estadoChipHtml(editingPlace() || {});
  $('#tagStepTitle').textContent = form.cambiando
    ? 'Elige una o más etiquetas y toca «Listo»'
    : 'Elige la etiqueta';
  renderFormVisits();
  updateSaveButton();
}

// En el paso 2, al editar una casa con historial: su estado y el acceso a las visitas.
function renderFormVisits() {
  const p = editingPlace();
  const row = $('#placeVisitsRow');
  row.hidden = form.paso !== 2 || !p || !(p.visits || []).length;
  if (row.hidden) return;
  $('#placeVisitsText').textContent = resumenVisitas(p);
  $('#placeVisitsText').className = `visits-${estadoVisitas(p)}`;
}

// Las otras casas del territorio, como puntos chicos en el mapa del formulario: ayudan a ver
// si la casa ya estaba marcada.
function renderFormOthers(territory) {
  formOtros.clearLayers();
  for (const p of state.places) {
    if (p.territory !== territory || !activo(p) || p.id === form.editing?.id) continue;
    L.circleMarker([p.lat, p.lng], {
      radius: 5, weight: 2, color: '#fff', fillColor: placeColor(p), fillOpacity: 0.9, interactive: false,
    }).addTo(formOtros);
  }
}

// Formulario por pasos: primero la etiqueta (obligatoria), después la ubicación y los datos,
// con el mapa ocupando el espacio libre.
function goToStep(paso) {
  form.paso = paso;
  if (paso === 2) form.cambiando = false;
  $('#placeStepTag').hidden = paso !== 1;
  $('#placeStepLoc').hidden = paso !== 2;
  $('#placeTagSummary').hidden = paso !== 2;
  // "Se registrará a nombre de…" va en el paso 1; al editar, "Registrado por…" también en el 2.
  $('#placeMeta').hidden = paso === 2 && !form.editing;
  renderFormTags();
  $('#placeDialog .sheet-body').scrollTop = 0;
  if (paso === 2) requestAnimationFrame(frameFormMap);
}

// Toque en una etiqueta del paso 1. La primera vez elige esa sola y avanza; después de
// "Cambiar" se pueden marcar o desmarcar varias. Una etiqueta recién creada queda marcada.
function pickTag(id, nueva = false) {
  if (etiquetasBloqueadas(editingPlace()).has(id)) return;
  if (!form.cambiando) {
    form.tags = new Set([id]);
    goToStep(2);
    return;
  }
  if (form.tags.has(id) && !nueva) form.tags.delete(id);
  else form.tags.add(id);
  renderFormTags();
}

// Al mostrar el mapa del paso 2: se ajusta a su tamaño y se centra en el pin
// o, si todavía no hay ubicación, en el último punto o la zona del territorio.
function frameFormMap() {
  formMap.invalidateSize();
  updateFormMarker(false);
  if (form.lat != null) {
    formMap.setView([form.lat, form.lng], Math.max(formMap.getZoom(), 18));
    return;
  }
  const last = territoryPlaces().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
  const zona = perimetroBounds(state.territory);
  if (last) formMap.setView([last.lat, last.lng], 17);
  else if (zona) formMap.fitBounds(zona, { padding: [10, 10] });
}

function openPlaceDialog(place = null) {
  if (!state.territory) {
    openTerritoryDialog();
    return;
  }
  ensureFormMap();
  const territory = place ? place.territory : state.territory;
  if (formPerimetrosDe !== territory) {
    formPerimetros?.remove();
    formPerimetros = perimetrosLayer(formMap, territory);
    formPerimetrosDe = territory;
  }
  form.editing = place;
  renderFormOthers(territory);
  quitarResaltado();
  form.tags = new Set(place ? (place.tags || []).filter((id) => state.tagsById.has(id)) : []);
  form.lat = place ? place.lat : null;
  form.lng = place ? place.lng : null;
  form.accuracy = place ? place.accuracy : null;
  form.fixTime = 0;
  form.lecturas = 0;
  form.revisando = false;
  form.manual = place ? !!place.manual : false;
  renderGpsStatus();

  $('#placeTitle').textContent = place ? `Editar · Territorio ${place.territory}` : `Nueva · Territorio ${state.territory}`;
  $('#addressInput').value = place?.address || '';
  $('#notesInput').value = place?.notes || '';
  $('#deletePlaceBtn').hidden = !place;
  $('#placeMeta').textContent = place
    ? `Registrado por ${place.createdBy || 'sin nombre'} el ${fmtDateTime(place.createdAt)}.`
    : `Se registrará a nombre de ${state.name}.`;

  const dlg = $('#placeDialog');
  if (!dlg.open) dlg.showModal();
  // Un lugar ya guardado tiene su etiqueta (o su historial): se abre directo en el paso 2.
  form.cambiando = false;
  goToStep(hasTag() ? 2 : 1);

  if (place) {
    stopGps();
    renderGpsStatus();
  } else {
    // El GPS empieza ya: mientras se elige la etiqueta, va juntando lecturas.
    startGps();
  }
}

// Revisión del pin antes de guardar: se congela el punto (lo que se revisa es lo que se guarda),
// se acerca el mapa y se muestra el satélite, si está disponible.
function startPinCheck() {
  stopGps();
  form.revisando = true;
  renderGpsStatus();
  $('#placeDialog .sheet-body').scrollTop = 0;
  formMap.setView([form.lat, form.lng], 19);
  formFondo.verSatelite();
}

// Aviso (sin bloquear) si el punto parece caer fuera del perímetro del territorio.
function confirmInsideTerritory() {
  const territory = form.editing ? form.editing.territory : state.territory;
  const moved = !form.editing || form.editing.lat !== form.lat || form.editing.lng !== form.lng;
  if (!moved) return true;
  const check = revisarPunto(territory, form.lat, form.lng);
  if (check.ok) return true;
  return confirm(check.otro
    ? `Este punto parece estar en el territorio ${check.otro}, no en el ${territory}.\n\n¿Guardarlo igual en el territorio ${territory}?`
    : `Este punto parece estar fuera del territorio ${territory}.\n\n¿Guardarlo igual?`);
}

async function savePlace() {
  if (!locationIsGood()) {
    toast(form.lat == null
      ? 'Todavía no hay ubicación. Espera la señal del GPS.'
      : `La precisión todavía no es buena (±${Math.round(form.accuracy)} m). Espera unos segundos o corrige el punto en el mapa.`);
    return;
  }
  if (!hasTag()) {
    toast('Elige al menos una etiqueta antes de guardar.');
    return;
  }
  if (needsPinCheck() && !form.revisando) {
    startPinCheck();
    return;
  }
  if (!confirmInsideTerritory()) return;
  const now = new Date().toISOString();
  const address = cleanText($('#addressInput').value, 200);
  const notes = cleanText($('#notesInput').value, 1000);
  const anterior = editingPlace();

  // Una casa nueva muy cerca de otra ya registrada puede ser la misma casa:
  // entonces se anota en su historial, no se crea otro punto.
  if (!anterior) {
    const misma = await preguntarMismaCasa();
    if (misma === null) return; // cerró la pregunta sin elegir: sigue en el formulario
    if (misma) {
      await anotarEnCasaYaRegistrada(misma, address, notes, now);
      return;
    }
  }

  const base = anterior || {
    id: newId(),
    territory: state.territory,
    createdBy: state.name,
    createdAt: now,
  };
  // Si solo tenía la primera visita y se le quitó "No en casa" (estaba mal puesta), no queda historial.
  const visits = !form.tags.has(NO_EN_CASA) && !visitasReales(base).length ? [] : base.visits;
  const record = normalizarLugar({
    ...base,
    lat: form.lat,
    lng: form.lng,
    accuracy: form.manual ? null : (form.accuracy ?? null),
    manual: form.manual,
    address,
    notes,
    tags: [...form.tags],
    visits,
    updatedAt: now,
  });
  try {
    await putPlaces([record]);
  } catch (e) {
    toast(`No se pudo guardar: ${e.message}`);
    return;
  }
  closePlaceDialog();
  render();
  toast(anterior ? 'Cambios guardados' : 'Ubicación guardada');
  askPersist();
}

// Casas ya registradas a menos de 20 m del punto nuevo (las 3 más cercanas). No cuentan las que
// registraste hoy: al recorrer, la casa de al lado suele estar a menos de 20 m y no es la misma.
function casasYaRegistradas() {
  const mias = new Set(hoyDeRecorrido().filter((x) => x.registrada).map((x) => x.place.id));
  return lugaresCerca(territoryPlaces().filter((p) => !mias.has(p.id)), form.lat, form.lng, MISMA_CASA_M).slice(0, 3);
}

function resumenCasa(p) {
  return (p.visits || []).length
    ? resumenVisitas(p)
    : `Registrada por ${p.createdBy || 'sin nombre'} el ${fmtDateTime(p.createdAt)}`;
}

// Pregunta si el punto nuevo es una casa ya registrada.
// Devuelve esa casa, false si es otra casa, o null si se cerró sin elegir.
function preguntarMismaCasa() {
  const cands = casasYaRegistradas();
  if (!cands.length) return Promise.resolve(false);
  const conVisita = !!resultadoDeEtiquetas(form.tags);
  $('#sameHouseIntro').textContent = conVisita
    ? 'Si es una de estas, se anota la visita en su historial en vez de crear otro punto.'
    : 'Si es una de estas, la etiqueta se suma a esa casa en vez de crear otro punto.';
  $('#sameHouseList').innerHTML = cands.map(({ place: p, dist }) => `
    <li class="same-item">
      <div class="same-head"><span class="place-dist">a ${Math.max(1, Math.round(dist))} m</span>
        <strong>${p.address ? esc(p.address) : 'Sin dirección'}</strong></div>
      <div class="tags">${tagsHtml(p)}</div>
      <div class="muted small">${esc(resumenCasa(p))}</div>
      <button type="button" class="btn btn-wide" data-misma="${esc(p.id)}">${conVisita ? 'Es esta casa: anotar la visita' : 'Es esta casa: sumar la etiqueta'}</button>
    </li>`).join('');
  resaltarEnFormMap(cands.map((c) => c.place));
  const dlg = $('#sameHouseDialog');
  return new Promise((resolve) => {
    let respuesta = null;
    const elegir = (e) => {
      const btn = e.target.closest('[data-misma]');
      if (!btn) return;
      respuesta = placeById(btn.dataset.misma) || null;
      dlg.close();
    };
    const otra = () => { respuesta = false; dlg.close(); };
    $('#sameHouseList').addEventListener('click', elegir);
    $('#sameHouseNo').addEventListener('click', otra);
    dlg.addEventListener('close', () => {
      $('#sameHouseList').removeEventListener('click', elegir);
      $('#sameHouseNo').removeEventListener('click', otra);
      quitarResaltado();
      resolve(respuesta);
    }, { once: true });
    dlg.showModal();
  });
}

function resaltarEnFormMap(places) {
  quitarResaltado();
  formResaltado = L.layerGroup(places.map((p) => L.circleMarker([p.lat, p.lng], {
    radius: 14, weight: 3, color: '#d98b00', dashArray: '4 4', fill: false, interactive: false,
  }))).addTo(formMap);
  const bounds = L.latLngBounds([[form.lat, form.lng], ...places.map((p) => [p.lat, p.lng])]);
  formMap.fitBounds(bounds, { padding: [40, 40], maxZoom: 19 });
}

function quitarResaltado() {
  formResaltado?.remove();
  formResaltado = null;
}

// "Es esta casa": lo que se iba a registrar se anota en la casa que ya estaba.
async function anotarEnCasaYaRegistrada(p, address, notes, now) {
  const actual = placeById(p.id) || p;
  const record = anotarEnCasa(actual, {
    tags: [...form.tags].filter((id) => state.tagsById.has(id)), by: state.name, notes, address, visitaId: newId(), now,
  });
  try {
    await putPlaces([record]);
  } catch (e) {
    toast(`No se pudo guardar: ${e.message}`);
    return;
  }
  closePlaceDialog();
  render();
  const r = resultadoDeEtiquetas(form.tags);
  toast(r === NO_EN_CASA ? 'Visita anotada en la casa ya registrada: sigue pendiente'
    : r === QUIERE_ESTUDIO ? 'Visita anotada en la casa ya registrada: «Quiere estudio»'
      : r === ATENDIO ? 'Visita anotada en la casa ya registrada: atendió'
        : 'Etiqueta sumada a la casa ya registrada');
  askPersist();
}

// La ubicación no se borra: queda marcada como eliminada para que, al compartir el territorio,
// también se quite en los otros celulares.
async function deletePlace() {
  const p = editingPlace();
  if (!p || !confirm('¿Eliminar esta ubicación?\n\nSi compartes el territorio, también se quitará en los celulares que reciban tu archivo.')) return;
  try {
    await putPlaces([{ ...p, eliminado: true, updatedAt: new Date().toISOString() }]);
  } catch (e) {
    toast(`No se pudo eliminar: ${e.message}`);
    return;
  }
  closePlaceDialog();
  render();
  toast('Ubicación eliminada');
}

/* ---------- Visitas ---------- */

const visitForm = { id: null, result: null };

function openVisitDialog(id) {
  const p = placeById(id);
  if (!p) return;
  visitForm.id = id;
  visitForm.result = null;
  $('#visitNotes').value = '';
  const estaPendiente = pendiente(p);
  $('#visitTitle').textContent = estaPendiente ? 'Registrar visita' : 'Visitas';
  $('#visitResults [data-result="no-en-casa"]').textContent = estaPendiente ? 'Sigue no en casa' : 'No en casa';
  $('#visitPlace').innerHTML = (p.address ? `<strong>${esc(p.address)}</strong>` : '<span class="muted">Sin dirección</span>')
    + (p.notes ? `<span class="visit-place-notes">${esc(p.notes)}</span>` : '');
  $('#visitMapsLink').href = mapsUrl(p.lat, p.lng);
  // Con el formulario de esta casa abierto no se ofrece editar.
  $('#visitEditBtn').hidden = $('#placeDialog').open;
  renderVisitDialog();
  $('#visitDialog').showModal();
}

function renderVisitDialog() {
  const p = placeById(visitForm.id);
  if (!p) return;
  $('#visitHistory').innerHTML = [...(p.visits || [])].reverse().map((v) => `
    <li class="visit visit-${esc(v.result)}">
      <div class="visit-head"><strong>${esc(textoVisita(v))}</strong>
        <span class="muted">${esc(fmtDiaHora(v.at))}${v.by ? ` · ${esc(v.by)}` : ''}</span></div>
      ${v.notes ? `<div class="visit-notes">${esc(v.notes)}</div>` : ''}
    </li>`).join('') || '<li class="muted">Todavía no hay visitas.</li>';
  for (const b of document.querySelectorAll('#visitResults [data-result]')) {
    const on = b.dataset.result === visitForm.result;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  }
  const r = visitForm.result;
  $('#visitHint').textContent = !r ? ''
    : r === NO_EN_CASA ? 'La casa sigue pendiente: habrá que volver.'
      : 'Con esto se cierra el historial: la casa deja de estar pendiente.';
  const btn = $('#saveVisitBtn');
  btn.disabled = !r;
  btn.textContent = r ? 'Guardar visita' : 'Elige cómo te fue';
}

async function saveVisit() {
  const p = placeById(visitForm.id);
  if (!p || !visitForm.result) return;
  const now = new Date();
  const visita = {
    id: newId(),
    at: now.toISOString(),
    by: state.name,
    result: visitForm.result,
    notes: cleanText($('#visitNotes').value, 500),
  };
  const record = agregarVisita(p, visita, now);
  try {
    await putPlaces([record]);
  } catch (e) {
    toast(`No se pudo guardar: ${e.message}`);
    return;
  }
  $('#visitDialog').close();
  if ($('#placeDialog').open && form.editing?.id === record.id) {
    // El formulario de esa casa está abierto: se pone al día (las etiquetas las define el historial).
    const otras = [...form.tags].filter((id) => id !== NO_EN_CASA && id !== QUIERE_ESTUDIO);
    form.tags = new Set([...record.tags.filter((id) => state.tagsById.has(id)), ...otras]);
    renderFormTags();
  }
  render();
  const visitar = state.modo === 'visitar';
  toast(visita.result === NO_EN_CASA ? `Visita guardada: sigue pendiente${visitar ? ' (en «Visitadas hoy»)' : ''}`
    : visita.result === ATENDIO ? `Casa atendida: ya no está pendiente${visitar ? '' : ' (filtro «Atendidos»)'}`
      : 'Visita guardada: «Quiere estudio»');
  askPersist();
}

/* ---------- Ronda del territorio ---------- */

function renderRonda() {
  const n = territoryPlaces().filter(pendiente).length;
  const u = state.territory ? ultimaRonda(territoryRecords(), state.territory) : null;
  $('#rondaInfo').textContent = u
    ? `Última ronda cerrada: ${fmtDateTime(u.at)}${u.by ? ` por ${u.by}` : ''}.`
    : 'Este territorio todavía no tiene rondas cerradas.';
  const btn = $('#cerrarRondaBtn');
  btn.textContent = n ? `Cerrar la ronda (${plural(n, 'pendiente', 'pendientes')})` : 'Cerrar la ronda';
  btn.disabled = !n;
}

// El encargado cierra la ronda: los "No en casa" pendientes pasan al historial. El cierre viaja en
// el archivo del territorio como una visita más, así llega a todos los que lo importen.
async function cerrarRondaTerritorio() {
  const t = state.territory;
  const n = territoryPlaces().filter(pendiente).length;
  if (!t || !n) return;
  const msg = `¿Cerrar la ronda del territorio ${t}?\n\n`
    + `${plural(n, 'casa «No en casa» pendiente pasa', 'casas «No en casa» pendientes pasan')} al historial `
    + 'y ya no aparecen para visitar.\n\n'
    + 'Hazlo solo si eres el encargado y el territorio ya se terminó de trabajar. No se puede deshacer.';
  if (!confirm(msg)) return;
  const cambiados = cerrarRonda(state.places, t, state.name);
  try {
    await putPlaces(cambiados);
  } catch (e) {
    toast(`No se pudo cerrar la ronda: ${e.message}`);
    return;
  }
  render();
  toast(`Ronda cerrada: ${plural(cambiados.length, 'casa pasó', 'casas pasaron')} al historial. `
    + 'Envía el archivo del territorio para que el cierre llegue a los demás.', 7000);
}

/* ---------- Casas repetidas ---------- */

const NO_DUPLICADOS_KEY = 'noDuplicados';

function paresIgnorados() {
  try {
    return new Set(JSON.parse(localStorage.getItem(NO_DUPLICADOS_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

function duplicadosDelTerritorio() {
  return posiblesDuplicados(territoryPlaces(), paresIgnorados());
}

function renderDupButton() {
  const n = duplicadosDelTerritorio().length;
  $('#dupBtn').textContent = n ? `Revisar (${n})` : 'Revisar';
}

// Claves de los pares por los que se pregunta al importar; null cuando se abre desde Ajustes.
let dupImport = null;

function paresParaRevisar() {
  if (!dupImport) return duplicadosDelTerritorio();
  return posiblesDuplicados(state.places, paresIgnorados())
    .filter(({ a, b }) => dupImport.has(claveParDuplicado(a.id, b.id)));
}

function openDupDialog() {
  dupImport = null;
  $('#dupIntro').hidden = true;
  renderDupList();
  $('#dupDialog').showModal();
}

// Al importar: pregunta si las casas que coinciden con otras que ya estaban se combinan.
function preguntarCombinar(pares, resumen) {
  dupImport = new Set([...(dupImport || []), ...pares.map(({ a, b }) => claveParDuplicado(a.id, b.id))]);
  $('#dupIntro').textContent = `${resumen} Estas casas están muy cerca de otras que ya tenías. ¿Las combinamos? `
    + 'Si cierras sin elegir, quedan las dos y las puedes revisar en Ajustes → Casas repetidas.';
  $('#dupIntro').hidden = false;
  renderDupList();
  // Pueden llegar varios archivos seguidos: la ventana ya está abierta.
  if (!$('#dupDialog').open) $('#dupDialog').showModal();
}

function dupCasaHtml(p) {
  return `<div class="dup-casa">
    <strong>${p.address ? esc(p.address) : 'Sin dirección'}</strong>
    <span class="muted small">${esc(resumenVisitas(p))}</span>
    <span class="muted small">Marcada por ${esc(p.createdBy || 'sin nombre')} el ${esc(fmtDateTime(p.createdAt))}</span>
  </div>`;
}

function renderDupList() {
  const pares = paresParaRevisar();
  $('#dupTitle').textContent = dupImport ? '¿Es la misma casa?' : `Casas repetidas · Territorio ${state.territory}`;
  $('#dupList').innerHTML = pares.map(({ a, b, dist }) => `
    <li class="dup-par">
      <p class="dup-dist">${dupImport ? `Territorio ${esc(a.territory)} · ` : ''}A ${Math.max(1, Math.round(dist))} m una de otra</p>
      ${dupCasaHtml(a)}${dupCasaHtml(b)}
      <div class="row">
        <button type="button" class="btn btn-small" data-unir="${esc(a.id)}|${esc(b.id)}">${dupImport ? 'Combinar: es la misma' : 'Unir: es la misma'}</button>
        <button type="button" class="btn btn-small btn-outline" data-distintas="${esc(a.id)}|${esc(b.id)}">Son distintas</button>
      </div>
    </li>`).join('') || '<li class="muted">No hay casas repetidas en este territorio.</li>';
  renderDupButton();
  if (dupImport && !pares.length && $('#dupDialog').open) $('#dupDialog').close(); // ya se respondió todo
}

// Se queda la casa marcada primero; la otra se une a ella con todas sus visitas.
async function unirDuplicados(ids) {
  const [a, b] = ids.split('|').map(placeById);
  if (!a || !b) return;
  const { principal, otro } = unirLugares(a, b);
  try {
    await putPlaces([principal, otro]);
  } catch (e) {
    toast(`No se pudo unir: ${e.message}`);
    return;
  }
  render();
  renderDupList();
  toast(`Unidas: ${plural(principal.visits.length, 'visita', 'visitas')} en una sola casa`);
}

function marcarDistintas(ids) {
  const [a, b] = ids.split('|');
  const set = paresIgnorados();
  set.add(claveParDuplicado(a, b));
  localStorage.setItem(NO_DUPLICADOS_KEY, JSON.stringify([...set]));
  renderDupList();
}

function closePlaceDialog() {
  stopGps();
  const dlg = $('#placeDialog');
  if (dlg.open) dlg.close();
}

/* ---------- Etiquetas ---------- */

let tagDialogCallback = null;
let selectedColor = CUSTOM_COLORS[0];

function openTagDialog(onCreated) {
  tagDialogCallback = onCreated;
  const used = new Set(state.tags.map((t) => t.color));
  selectedColor = CUSTOM_COLORS.find((c) => !used.has(c)) || CUSTOM_COLORS[0];
  $('#tagNameInput').value = '';
  renderSwatches();
  $('#tagDialog').showModal();
  $('#tagNameInput').focus();
}

function renderSwatches() {
  $('#tagColors').innerHTML = CUSTOM_COLORS.map((c) => `
    <button type="button" class="swatch ${c === selectedColor ? 'active' : ''}" style="--tag:${c}"
      data-color="${c}" aria-label="Color ${c}" aria-pressed="${c === selectedColor}"></button>`).join('');
}

async function createTag() {
  const name = cleanText($('#tagNameInput').value, 40).replace(/\s+/g, ' ');
  if (!name) return;
  if (state.tags.some((t) => normName(t.name) === normName(name))) {
    toast('Ya existe una etiqueta con ese nombre.');
    return;
  }
  const tag = { id: newId(), name, color: selectedColor, fixed: false, createdAt: new Date().toISOString() };
  await db.put('tags', tag);
  setTags([...state.tags, tag]);
  $('#tagDialog').close();
  tagDialogCallback?.(tag);
  render();
  toast(`Etiqueta “${name}” creada`);
}

async function deleteTag(id) {
  const tag = state.tagsById.get(id);
  if (!tag || tag.fixed) return;
  const affected = state.places.filter((p) => (p.tags || []).includes(id));
  const msg = affected.length
    ? `¿Eliminar la etiqueta “${tag.name}”? Se quitará de ${plural(affected.length, 'ubicación', 'ubicaciones')}.`
    : `¿Eliminar la etiqueta “${tag.name}”?`;
  if (!confirm(msg)) return;
  const updated = affected.map((p) => ({ ...p, tags: p.tags.filter((t) => t !== id) }));
  await db.putMany('places', updated);
  await db.remove('tags', id);
  const byId = new Map(updated.map((p) => [p.id, p]));
  state.places = state.places.map((p) => byId.get(p.id) || p);
  setTags(state.tags.filter((t) => t.id !== id));
  render();
}

/* ---------- Territorios ---------- */

// Botones con los territorios no cedidos (los de territorios-data.js).
function territoryGridHtml(selected, counts) {
  return DISPONIBLES.map((t) => {
    const n = counts.get(t) || 0;
    const on = t === selected;
    return `
      <button type="button" class="terr-btn pick-btn${on ? ' active' : ''}" data-territory="${esc(t)}"
        aria-pressed="${on}" aria-label="Territorio ${esc(t)}${n ? `, ${plural(n, 'lugar', 'lugares')}` : ''}">
        <span class="terr-num">${esc(t.padStart(2, '0'))}</span>
        ${n ? `<span class="pick-count">${plural(n, 'lugar', 'lugares')}</span>` : ''}
      </button>`;
  }).join('');
}

function openTerritoryDialog() {
  const counts = placeCounts();
  $('#territoryGrid').innerHTML = territoryGridHtml(state.territory, counts);
  // Territorios cedidos o importados que todavía tienen lugares en este celular.
  const others = new Set([...counts.keys()].filter((t) => !DISPONIBLES.includes(t)));
  if (state.territory && !DISPONIBLES.includes(state.territory)) others.add(state.territory);
  $('#territoryList').innerHTML = [...others].sort(compareTerritories).map((t) => `
    <li><button type="button" class="territory-item ${t === state.territory ? 'active' : ''}" data-territory="${esc(t)}">
      <strong>Territorio ${esc(t)}</strong><span>${plural(counts.get(t) || 0, 'lugar', 'lugares')}</span>
    </button></li>`).join('');
  $('#territoryOthers').hidden = !others.size;
  $('#territoryDialog').showModal();
}

async function deleteTerritory() {
  const t = state.territory;
  if (!t) return;
  const n = territoryPlaces().length;
  const msg = n
    ? `¿Borrar el territorio ${t} con ${plural(n, 'lugar', 'lugares')} de este celular?\n\nAsegúrate de haberlo compartido antes. No se puede deshacer.`
    : `¿Quitar el territorio ${t}?`;
  if (!confirm(msg)) return;
  // También los lugares dados de baja: del territorio no queda nada en este celular.
  await db.removeMany('places', territoryRecords().map((p) => p.id));
  state.places = state.places.filter((p) => p.territory !== t);
  state.territory = '';
  localStorage.removeItem('territory');
  toast(`Territorio ${t} borrado`);
  render();
  openTerritoryDialog();
}

/* ---------- Compartir ---------- */

let shareText = '';

function openShareDialog() {
  const visitar = state.modo === 'visitar';
  const hoy = !visitar && !state.verTodo;
  const places = visitar ? listaVisitar().porVisitar : hoy ? hoyDeRecorrido().map((x) => x.place) : visiblePlaces();
  if (!territoryRecords().length) {
    toast('No hay ubicaciones para compartir en este territorio.');
    return;
  }
  const filterTag = state.tagsById.get(state.filter);
  const filterLabel = state.filter === FILTER_NONE ? 'Sin etiqueta'
    : state.filter === FILTER_ATENDIDOS ? 'Atendidos'
      : state.filter === FILTER_RONDA ? 'Ronda cerrada' : filterTag?.name;
  const cerrados = territoryPlaces().filter(oculto).length;
  const nota = visitar ? 'Solo los «No en casa» que faltan visitar.'
      : hoy ? 'Solo lo que registraste hoy. Toca «Ver todo el territorio» para enviar más.'
        : filterLabel ? `Solo los de “${esc(filterLabel)}”. Elige “Todas” para enviar todo.`
          : cerrados ? `Sin ${plural(cerrados, 'casa', 'casas')} del historial (atendidas o de una ronda cerrada).` : '';
  $('#shareSummary').innerHTML = `<strong>Territorio ${esc(state.territory)}</strong> · mensaje con ${plural(places.length, 'lugar', 'lugares')}`
    + (nota ? `<br><span class="muted small">${nota} El archivo lleva siempre el territorio completo.</span>` : '');
  shareText = buildShareText({ territory: state.territory, places, tagsById: state.tagsById, sharedBy: state.name });
  $('#sharePreview').textContent = shareText;
  $('#shareWhatsapp').href = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  $('#shareOtherBtn').textContent = navigator.share ? 'Otras apps' : 'Copiar texto';
  $('#shareDialog').showModal();
}

async function shareOther() {
  if (navigator.share) {
    try {
      await navigator.share({ text: shareText });
    } catch (e) {
      if (e.name !== 'AbortError') copyText(shareText);
    }
  } else {
    copyText(shareText);
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Texto copiado. Pégalo en WhatsApp.');
  } catch {
    toast('No se pudo copiar el texto.');
  }
}

async function shareFile(filename, content, title, type = 'text/plain') {
  // Para importar se usa .txt porque es el tipo que Android y iPhone dejan compartir con WhatsApp.
  const file = new File([content], filename, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('Archivo descargado. Lo encuentras en la carpeta Descargas.');
}

function appUrl() {
  return new URL('./', location.href).href;
}

/* ---------- Código QR ---------- */

const QR_QUIET = 4; // margen blanco estándar alrededor del código, en módulos

function makeQr(text) {
  const qrcode = window.qrcode;
  qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr;
}

function qrSvg(qr, label) {
  const n = qr.getModuleCount();
  const size = n + QR_QUIET * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) d += `M${c + QR_QUIET} ${r + QR_QUIET}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="${esc(label)}">
    <rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

// Imagen PNG con título, el QR y el enlace, lista para enviar o imprimir.
function qrPng(qr, url) {
  const W = 900;
  const H = 1120;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#1f5f8b';
  ctx.textAlign = 'center';
  ctx.font = 'bold 54px system-ui, sans-serif';
  ctx.fillText('Ubicaciones de Territorio', W / 2, 95);

  const n = qr.getModuleCount();
  const scale = Math.floor(760 / (n + QR_QUIET * 2));
  const qrSize = scale * (n + QR_QUIET * 2);
  const x0 = Math.round((W - qrSize) / 2);
  const y0 = 140;
  ctx.fillStyle = '#000';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) ctx.fillRect(x0 + (c + QR_QUIET) * scale, y0 + (r + QR_QUIET) * scale, scale, scale);
    }
  }

  ctx.fillStyle = '#1c2630';
  ctx.font = '34px system-ui, sans-serif';
  ctx.fillText('Escanea con la cámara del celular', W / 2, y0 + qrSize + 60);
  ctx.fillStyle = '#5f6b76';
  ctx.font = '28px system-ui, sans-serif';
  ctx.fillText(url, W / 2, y0 + qrSize + 110);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

function openQrDialog() {
  if (!window.qrcode) {
    toast('No se pudo generar el código QR.');
    return;
  }
  const url = appUrl();
  $('#qrBox').innerHTML = qrSvg(makeQr(url), `Código QR para abrir ${url}`);
  $('#qrUrl').textContent = url;
  $('#qrDialog').showModal();
}

async function shareQrImage() {
  const url = appUrl();
  const blob = await qrPng(makeQr(url), url);
  if (!blob) {
    toast('No se pudo crear la imagen.');
    return;
  }
  shareFile('qr-ubicaciones-territorio.png', blob, 'Código QR de Ubicaciones de Territorio', 'image/png');
}

// Mensaje para invitar a otros a instalar la app.
function appInviteText() {
  const url = appUrl();
  return [
    'Te comparto la app *Ubicaciones de Territorio*: sirve para guardar las casas del territorio con etiquetas y observaciones, aun sin internet, y enviarlas por WhatsApp.',
    '',
    url,
    '',
    'Para instalarla:',
    '• Android: ábrela en Chrome y toca "Instalar" (o menú ⋮ → "Agregar a la pantalla principal").',
    '• iPhone: ábrela en Safari, toca Compartir (si no lo ves, está dentro de los tres puntos •••) → "Agregar a inicio".',
  ].join('\n');
}

function setupShareApp() {
  $('#qrBtn').addEventListener('click', openQrDialog);
  $('#qrShareBtn').addEventListener('click', shareQrImage);
  closeOnBackdrop($('#qrDialog'));
  $('#shareAppWhatsapp').href = `https://wa.me/?text=${encodeURIComponent(appInviteText())}`;
  $('#shareAppOtherBtn').textContent = navigator.share ? 'Otras apps' : 'Copiar enlace';
  $('#shareAppOtherBtn').addEventListener('click', async () => {
    const text = appInviteText();
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Ubicaciones de Territorio', text });
        return;
      } catch (e) {
        if (e.name === 'AbortError') return;
      }
    }
    copyText(text);
  });
}

function exportCsv() {
  if (!state.places.length) {
    toast('No hay ubicaciones guardadas.');
    return;
  }
  const { decimal, sep } = csvSettings(navigator.language);
  const csv = buildCsv({ places: state.places, tags: state.tags, tagsById: state.tagsById, decimal, sep });
  shareFile(nombreArchivo('ubicaciones', { sharedBy: state.name, ext: 'csv' }), csv, 'Ubicaciones (CSV)', 'text/csv');
}

// El archivo lleva todo el territorio, sin filtros: las casas atendidas, el historial de visitas
// y las bajas, para que al combinarlo en otro celular no se pierda nada.
function shareTerritoryFile() {
  const data = buildExport({
    places: territoryRecords(), tagsById: state.tagsById, exportedBy: state.name, territory: state.territory,
  });
  shareFile(
    nombreArchivoTerritorio({ territory: state.territory, sharedBy: state.name }),
    JSON.stringify(data),
    `Territorio ${state.territory} (${plural(territoryPlaces().length, 'lugar', 'lugares')})`,
  );
}

function backup() {
  if (!state.places.length) {
    toast('No hay ubicaciones guardadas.');
    return;
  }
  const data = buildExport({
    places: state.places,
    tagsById: state.tagsById,
    exportedBy: state.name,
    allTags: state.tags.filter((t) => !t.fixed),
  });
  shareFile(nombreArchivo('respaldo-ubicaciones', { sharedBy: state.name }), JSON.stringify(data), 'Respaldo de ubicaciones');
}

// Al importar: si hay casas que en el mapa caen en otro territorio, pregunta si se pasan a ese.
// Devuelve las casas que se pasaron, ya guardadas.
async function preguntarTerritorio(ids) {
  const movidas = [];
  const lugares = state.places.filter((p) => ids.has(p.id) && activo(p));
  for (const { de, a, lugares: casas } of enOtroTerritorio(lugares, DISPONIBLES)) {
    const n = casas.length;
    const una = n === 1;
    const detalle = casas.slice(0, 5).map((p) => `• ${p.address || p.notes || 'Sin dirección'}${p.createdBy ? ` (${p.createdBy})` : ''}`);
    if (n > 5) detalle.push(`• y ${n - 5} más`);
    if (!confirm(`${plural(n, 'casa marcada', 'casas marcadas')} en el territorio ${de} ${una ? 'está' : 'están'} en el territorio ${a}:\n\n`
      + `${detalle.join('\n')}\n\n¿${una ? 'La' : 'Las'} pasamos al territorio ${a}?`)) continue;
    const updatedAt = new Date().toISOString();
    movidas.push(...casas.map((p) => ({ ...p, territory: a, updatedAt })));
  }
  if (movidas.length) await putPlaces(movidas);
  return movidas;
}

async function importFile(file) {
  if (!file) return;
  try {
    const incoming = parseImport(await file.text());
    const { placesToPut, tagsToPut, stats } = mergeImport({
      existingPlaces: state.places,
      existingTags: state.tags,
      incoming,
    });
    await db.putMany('tags', tagsToPut);
    await db.putMany('places', placesToPut);
    setTags([...state.tags, ...tagsToPut]);
    const byId = new Map(state.places.map((p) => [p.id, p]));
    const nuevas = new Set(placesToPut.filter((p) => !byId.has(p.id) && activo(p)).map((p) => p.id));
    for (const p of placesToPut) byId.set(p.id, p);
    state.places = [...byId.values()];

    const ids = new Set(incoming.places.map((p) => p.id));
    const movidas = await preguntarTerritorio(ids);
    for (const p of movidas) nuevas.add(p.id); // en su nuevo territorio también pueden estar repetidas

    const territories = [...new Set(state.places.filter((p) => ids.has(p.id)).map((p) => p.territory))].sort(compareTerritories);
    const anterior = state.territory;
    if (territories.length === 1 && territories[0] !== state.territory) setTerritory(territories[0]);
    // Se muestra todo junto: lo que ya estaba y lo que llegó ("Hoy" solo tiene lo que registró uno mismo).
    if (state.modo === 'recorrer' && ids.size) state.verTodo = true;
    state.filter = 'all';
    mapNeedsFit = true;
    updateBars();
    render();

    const parts = [];
    if (stats.added) parts.push(plural(stats.added, 'nueva', 'nuevas'));
    if (stats.updated) parts.push(plural(stats.updated, 'actualizada', 'actualizadas'));
    if (stats.visits) parts.push(plural(stats.visits, 'visita nueva', 'visitas nuevas'));
    if (stats.removed) parts.push(plural(stats.removed, 'eliminada', 'eliminadas'));
    if (stats.unchanged) parts.push(`${stats.unchanged} ya estaban`);
    if (incoming.invalid) parts.push(`${incoming.invalid} con errores`);
    for (const t of new Set(movidas.map((p) => p.territory))) {
      const n = movidas.filter((p) => p.territory === t).length;
      parts.push(`${n} ${n === 1 ? 'pasó' : 'pasaron'} al territorio ${t}`);
    }
    const from = incoming.exportedBy ? ` de ${incoming.exportedBy}` : '';
    // Si llegaron casas para visitar, se recuerda el modo "Visitar".
    const pendientes = territoryPlaces().filter(pendiente).length;
    const sugerencia = state.modo === 'recorrer' && pendientes && (stats.added || stats.updated)
      ? ` Hay ${plural(pendientes, '«No en casa» pendiente', '«No en casa» pendientes')}: toca «Visitar No en casa» para verlos.`
      : '';
    // Al pasar a otro territorio parece que las casas de antes se borraron: se avisa que siguen.
    const quedan = anterior && anterior !== state.territory
      ? state.places.filter((p) => p.territory === anterior && activo(p)).length : 0;
    const siguen = quedan
      ? ` Ahora ves el territorio ${state.territory}; en el ${anterior} ${quedan === 1 ? 'sigue guardado 1 lugar' : `siguen guardados ${quedan} lugares`}.`
      : '';
    const resumen = `Importado${from}: ${parts.join(', ') || 'sin ubicaciones'}. Territorio(s): ${territories.join(', ') || '—'}.${siguen}`;
    const repetidas = repetidasAlImportar(state.places, nuevas, paresIgnorados());
    if (repetidas.length) preguntarCombinar(repetidas, resumen);
    else toast(resumen + sugerencia, sugerencia || siguen ? 8000 : 5000);
    askPersist();
  } catch (e) {
    toast(e.message, 5000);
  }
}

/* ---------- Instalación y actualizaciones ---------- */

let installPrompt = null;

function setupInstall() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) return;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (isIos) {
    $('#installCard').hidden = false;
    $('#installText').innerHTML = 'En iPhone: abre esta página en <strong>Safari</strong>, toca <strong>Compartir</strong> (si no lo ves, está dentro de los tres puntos <strong>•••</strong>) y luego <strong>“Agregar a inicio”</strong>.';
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
    $('#installCard').hidden = false;
    $('#installText').textContent = 'Instálala para abrirla como una app, sin internet y desde la pantalla de inicio.';
    $('#installBtn').hidden = false;
  });
  $('#installBtn').addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    $('#installCard').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('#installCard').hidden = true; });
}

async function setupServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  let reloading = false;
  let userAskedUpdate = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!userAskedUpdate || reloading) return;
    reloading = true;
    location.reload();
  });
  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    const showUpdate = () => {
      $('#updateBanner').hidden = false;
      $('#updateBtn').onclick = () => {
        userAskedUpdate = true;
        reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
      };
    };
    if (reg.waiting && navigator.serviceWorker.controller) showUpdate();
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdate();
      });
    });
    // Buscar versión nueva cuando la app vuelve a primer plano.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) reg.update().catch(() => {});
    });
  } catch (e) {
    console.warn('Service worker no registrado', e);
  }
}

function setupOnlineBadge() {
  const update = () => { $('#offlineBadge').hidden = navigator.onLine; };
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
}

/* ---------- Eventos ---------- */

function closeOnBackdrop(dlg) {
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) dlg.close();
  });
}

function bindEvents() {
  for (const tab of document.querySelectorAll('.tab')) {
    tab.addEventListener('click', () => switchView(tab.dataset.view));
  }
  $('#territoryBtn').addEventListener('click', openTerritoryDialog);
  for (const b of document.querySelectorAll('.modo-btn')) {
    b.addEventListener('click', () => setModo(b.dataset.modo));
  }
  document.addEventListener('visibilitychange', seguimiento);
  $('#shareBtn').addEventListener('click', openShareDialog);
  $('#addBtn').addEventListener('click', () => openPlaceDialog());

  $('#filterBar').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filter]');
    if (!btn) return;
    state.filter = state.filter === btn.dataset.filter ? 'all' : btn.dataset.filter;
    mapNeedsFit = true;
    render();
  });

  $('#placeList').addEventListener('click', (e) => {
    const edit = e.target.closest('[data-edit]');
    const show = e.target.closest('[data-show]');
    const visit = e.target.closest('[data-visit]');
    if (edit) openPlaceDialog(placeById(edit.dataset.edit));
    else if (show) focusPlace(show.dataset.show);
    else if (visit) openVisitDialog(visit.dataset.visit);
  });

  // Cerrar diálogos con su botón ✕
  for (const btn of document.querySelectorAll('[data-close]')) {
    btn.addEventListener('click', () => btn.closest('dialog').close());
  }
  for (const id of ['#territoryDialog', '#shareDialog', '#tagDialog', '#dupDialog']) closeOnBackdrop($(id));

  // Formulario de ubicación
  const placeDialog = $('#placeDialog');
  placeDialog.addEventListener('close', () => {
    stopGps();
    formFondo?.restaurar();
  });
  $('#placeForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (form.paso === 1) {
      if (hasTag()) goToStep(2); // "Listo" después de "Cambiar"
      return;
    }
    savePlace();
  });
  $('#deletePlaceBtn').addEventListener('click', deletePlace);
  $('#formTags').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-tag]');
    if (chip) pickTag(chip.dataset.tag);
  });
  $('#addTagFormBtn').addEventListener('click', () => openTagDialog((tag) => pickTag(tag.id, true)));
  $('#changeTagsBtn').addEventListener('click', () => {
    form.cambiando = true;
    goToStep(1);
  });
  $('#placeVisitsBtn').addEventListener('click', () => {
    if (form.editing) openVisitDialog(form.editing.id);
  });

  // Visitas
  $('#visitResults').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-result]');
    if (!btn) return;
    visitForm.result = btn.dataset.result;
    renderVisitDialog();
  });
  $('#visitForm').addEventListener('submit', (e) => {
    e.preventDefault();
    saveVisit();
  });
  $('#visitEditBtn').addEventListener('click', () => {
    $('#visitDialog').close();
    const p = placeById(visitForm.id);
    if (p) openPlaceDialog(p);
  });
  $('#verTodoBtn').addEventListener('click', () => setVerTodo(!state.verTodo));
  $('#cerrarRondaBtn').addEventListener('click', cerrarRondaTerritorio);

  // Casas repetidas
  $('#dupBtn').addEventListener('click', openDupDialog);
  $('#dupDialog').addEventListener('close', () => { dupImport = null; });
  $('#dupList').addEventListener('click', (e) => {
    const unir = e.target.closest('[data-unir]');
    const distintas = e.target.closest('[data-distintas]');
    if (unir) unirDuplicados(unir.dataset.unir);
    else if (distintas) marcarDistintas(distintas.dataset.distintas);
  });

  // Etiquetas
  $('#addTagSettingsBtn').addEventListener('click', () => openTagDialog());
  $('#tagColors').addEventListener('click', (e) => {
    const sw = e.target.closest('[data-color]');
    if (!sw) return;
    selectedColor = sw.dataset.color;
    renderSwatches();
  });
  $('#tagForm').addEventListener('submit', (e) => {
    e.preventDefault();
    createTag();
  });
  $('#tagList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-delete-tag]');
    if (btn) deleteTag(btn.dataset.deleteTag);
  });

  // Territorios
  $('#territoryDialog').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-territory]');
    if (!btn) return;
    setTerritory(btn.dataset.territory);
    $('#territoryDialog').close();
  });
  $('#deleteTerritoryBtn').addEventListener('click', deleteTerritory);

  // Bienvenida (no se puede cerrar sin completar)
  const welcome = $('#welcomeDialog');
  welcome.addEventListener('cancel', (e) => e.preventDefault());
  $('#welcomeGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-territory]');
    if (!btn) return;
    welcomePick = btn.dataset.territory;
    for (const b of $('#welcomeGrid').querySelectorAll('[data-territory]')) {
      const on = b === btn;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
  });
  $('#welcomeForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = cleanText($('#welcomeName').value, 60);
    const t = welcomePick;
    if (!name) {
      toast('Escribe tu nombre para empezar.');
      $('#welcomeName').focus();
      return;
    }
    if (!t) {
      toast('Elige el territorio que vas a trabajar.');
      return;
    }
    setName(name);
    welcome.close();
    setTerritory(t);
    toast(`¡Listo, ${name}! Ya puedes guardar ubicaciones.`);
  });

  // Nombre
  $('#nameForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = cleanText($('#nameInput').value, 60);
    if (!name) {
      toast('Escribe tu nombre: va en cada lugar que registras y en el archivo que compartes.');
      $('#nameInput').value = state.name;
      $('#nameInput').focus();
      return;
    }
    setName(name);
    $('#nameInput').blur();
    toast('Nombre guardado');
  });

  // Compartir
  $('#shareFileBtn').addEventListener('click', shareTerritoryFile);
  $('#shareOtherBtn').addEventListener('click', shareOther);
  $('#backupBtn').addEventListener('click', backup);
  $('#csvBtn').addEventListener('click', exportCsv);
  $('#importInput').addEventListener('change', (e) => {
    importFile(e.target.files[0]);
    e.target.value = '';
  });
}

// Android: la app se abrió desde "Compartir" de WhatsApp con un archivo.
// El service worker lo dejó guardado en la caché 'share-inbox'.
async function importSharedFiles() {
  if (!new URLSearchParams(location.search).has('compartido')) return;
  history.replaceState(null, '', location.pathname);
  try {
    const inbox = await caches.open('share-inbox');
    const keys = await inbox.keys();
    if (!keys.length) {
      toast('No se recibió ningún archivo. En WhatsApp comparte el archivo, no el mensaje.', 6000);
      return;
    }
    for (const key of keys) {
      const res = await inbox.match(key);
      if (res) await importFile(await res.blob());
      await inbox.delete(key);
    }
  } catch (e) {
    toast(`No se pudo leer el archivo compartido: ${e.message}`, 6000);
  }
}

/* ---------- Inicio ---------- */

// La bienvenida pide los datos de "No en casa": solo se muestra en esa sección.
let welcomePick = '';
function showWelcomeIfNeeded() {
  if (state.name && state.territory) return;
  // Sin nombre no se puede usar la app, así que el saludo sale en cualquier sección.
  // Si ya hay nombre y solo falta el territorio, eso es cosa de "No en casa".
  if (state.name && seccionActual() !== 'no-en-casa') return;
  if ($('#welcomeDialog').open) return;
  $('#welcomeName').value = state.name;
  welcomePick = DISPONIBLES.includes(state.territory) ? state.territory : '';
  $('#welcomeGrid').innerHTML = territoryGridHtml(welcomePick, placeCounts());
  $('#welcomeDialog').showModal();
}

function onSectionChange(section) {
  if (section !== 'no-en-casa') pantallaCompleta(false);
  updateThemeColor();
  seguimiento();
  showWelcomeIfNeeded();
  if (section !== 'no-en-casa') return;
  switchView(state.view); // el mapa se vuelve a acomodar al mostrarse
}

async function init() {
  // Al recargar (por ejemplo, después de Actualizar) la página empieza arriba de todo.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);
  localStorage.removeItem('extraTerritories'); // lista de territorios escritos a mano (ya no se usa)
  bindEvents();
  initSecciones(onSectionChange);
  initCasas({
    pendientes: () => state.places.filter((p) => activo(p) && pendiente(p)),
    fichaCasa: fichaCasaHtml,
    irACasa,
    avisar: (m) => toast(m),
  });
  setupOnlineBadge();
  setupInstall();
  setupShareApp();
  try {
    await loadData();
  } catch (e) {
    toast(`Error al abrir los datos: ${e.message}`, 8000);
  }
  applyModo();
  switchView('list');
  render();
  await importSharedFiles();
  showWelcomeIfNeeded();
  setupServiceWorker();
}

init();
