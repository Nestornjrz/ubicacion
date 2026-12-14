import * as db from './db.js';
import {
  FIXED_TAGS, CUSTOM_COLORS, newId, normName, cleanText, compareTerritories,
  sortTags, placeTags, primaryTag, mapsUrl, fmtDateTime, fileDate, plural,
  buildShareText, buildExport, parseImport, mergeImport, buildCsv, csvSettings, migrateRenamedTags,
} from './data.js';
import { fondoMapa, pinIcon, placeMarker, locateControl, perimetrosLayer, perimetroBounds } from './map.js';
import { revisarPunto } from './perimetros.js';
import { OBJETIVO_LECTURAS, nuevaSerie, agregarLectura, promediar } from './gps.js';
import { initSecciones, seccionActual } from './territorios.js';
import { DISPONIBLES } from './territorios-data.js';

const L = window.L;
const $ = (sel) => document.querySelector(sel);
const NO_TAG_COLOR = '#78909c';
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

function territoryPlaces() {
  return state.places.filter((p) => p.territory === state.territory);
}

function visiblePlaces() {
  const list = territoryPlaces();
  if (state.filter === 'all') return list;
  if (state.filter === FILTER_NONE) return list.filter((p) => !placeTags(p, state.tagsById).length);
  return list.filter((p) => (p.tags || []).includes(state.filter));
}

function placeCounts() {
  const counts = new Map();
  for (const p of state.places) counts.set(p.territory, (counts.get(p.territory) || 0) + 1);
  return counts;
}

function setTerritory(t) {
  state.territory = t;
  state.filter = 'all';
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
  renderList();
  if (mainMap) renderMapMarkers();
  renderSettings();
}

function tagChip(tag, extra = '') {
  return `<span class="tag" style="--tag:${esc(tag.color)}" ${extra}>${esc(tag.name)}</span>`;
}

function renderFilters() {
  const bar = $('#filterBar');
  const list = territoryPlaces();
  const counts = new Map();
  let none = 0;
  for (const p of list) {
    const tags = placeTags(p, state.tagsById);
    if (!tags.length) none++;
    for (const t of tags) counts.set(t.id, (counts.get(t.id) || 0) + 1);
  }
  if (state.filter !== 'all' && state.filter !== FILTER_NONE && !state.tagsById.has(state.filter)) {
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
  bar.innerHTML = html;
}

function renderList() {
  const places = visiblePlaces().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const total = territoryPlaces().length;
  $('#emptyState').hidden = places.length > 0;
  $('#listSummary').textContent = total
    ? (places.length === total ? plural(total, 'lugar', 'lugares') : `${places.length} de ${total} lugares`)
    : '';
  $('#placeList').innerHTML = places.map((p) => {
    const tags = placeTags(p, state.tagsById);
    const color = (primaryTag(p, state.tagsById) || { color: NO_TAG_COLOR }).color;
    return `
      <li class="place" style="--tag:${esc(color)}">
        <button type="button" class="place-main" data-edit="${esc(p.id)}">
          <div class="tags">${tags.length ? tags.map((t) => tagChip(t)).join('') : '<span class="tag tag-none">Sin etiqueta</span>'}</div>
          <div class="place-address">${p.address ? esc(p.address) : '<span class="muted">Sin dirección</span>'}</div>
          ${p.notes ? `<div class="place-notes">${esc(p.notes)}</div>` : ''}
          <div class="place-meta">${esc(p.createdBy || 'Sin nombre')} · ${fmtDateTime(p.createdAt)}${accuracyText(p)}</div>
        </button>
        <div class="place-side">
          <button type="button" class="place-map-btn" data-show="${esc(p.id)}" aria-label="Ver en el mapa">
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zm0 0v14m6-12v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>
            Mapa
          </button>
          <a class="place-map-btn" href="${mapsUrl(p.lat, p.lng)}" target="_blank" rel="noopener" aria-label="Abrir en Google Maps">
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" fill="currentColor"/></svg>
            Google Maps
          </a>
        </div>
      </li>`;
  }).join('');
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
  const n = territoryPlaces().length;
  const delBtn = $('#deleteTerritoryBtn');
  delBtn.textContent = state.territory ? `Borrar territorio ${state.territory} (${plural(n, 'lugar', 'lugares')})` : 'Borrar territorio';
  // Un territorio disponible sin lugares no tiene nada que borrar.
  delBtn.disabled = !state.territory || (!n && DISPONIBLES.includes(state.territory));
}

async function renderStorageInfo() {
  let txt = `${plural(state.places.length, 'ubicación guardada', 'ubicaciones guardadas')} en este celular.`;
  try {
    if (navigator.storage?.persisted && await navigator.storage.persisted()) {
      txt += ' Almacenamiento protegido.';
    }
  } catch { /* sin soporte */ }
  $('#storageInfo').textContent = txt;
}

/* ---------- Vistas ---------- */

function switchView(view) {
  state.view = view;
  for (const tab of document.querySelectorAll('.tab')) {
    tab.setAttribute('aria-selected', String(tab.dataset.view === view));
  }
  for (const v of ['list', 'map', 'settings']) $(`#view-${v}`).hidden = v !== view;
  $('#filterBar').hidden = view === 'settings';
  $('#addBtn').hidden = view === 'settings';
  document.body.dataset.view = view;
  if (view === 'map') showMap();
  if (view === 'settings') renderStorageInfo();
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
    fondoMapa(mainMap, toast);
    mainMap.on('popupopen', (e) => {
      const node = e.popup.getElement();
      node?.querySelector('[data-edit]')?.addEventListener('click', (ev) => {
        const place = state.places.find((p) => p.id === ev.currentTarget.dataset.edit);
        if (place) openPlaceDialog(place);
      });
    });
  }
  requestAnimationFrame(() => {
    mainMap.invalidateSize();
    renderMapMarkers();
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
  const places = visiblePlaces();
  for (const p of places) {
    const color = (primaryTag(p, state.tagsById) || { color: NO_TAG_COLOR }).color;
    const m = placeMarker(p.lat, p.lng, color).bindPopup(popupHtml(p), { maxWidth: 260 });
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
  const tags = placeTags(p, state.tagsById);
  return `
    <div class="popup">
      <div class="tags">${tags.length ? tags.map((t) => tagChip(t)).join('') : '<span class="tag tag-none">Sin etiqueta</span>'}</div>
      ${p.address ? `<p><strong>${esc(p.address)}</strong></p>` : ''}
      ${p.notes ? `<p>${esc(p.notes)}</p>` : ''}
      <p class="muted small">${esc(p.createdBy || 'Sin nombre')} · ${fmtDateTime(p.createdAt)}</p>
      <div class="popup-actions">
        <button type="button" class="btn btn-small" data-edit="${esc(p.id)}">Editar</button>
        <a class="btn btn-small btn-outline" href="${mapsUrl(p.lat, p.lng)}" target="_blank" rel="noopener">Cómo llegar</a>
      </div>
    </div>`;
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

function locateMe(silent = false) {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition((pos) => {
    const { latitude: lat, longitude: lng, accuracy } = pos.coords;
    if (meLayer) meLayer.remove();
    meLayer = L.layerGroup([
      L.circle([lat, lng], { radius: accuracy, color: '#1a73e8', weight: 1, fillOpacity: 0.12 }),
      L.circleMarker([lat, lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#1a73e8', fillOpacity: 1 }),
    ]).addTo(mainMap);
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

// Toda ubicación debe llevar al menos una etiqueta.
function hasTag() {
  return [...form.tags].some((id) => state.tagsById.has(id));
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

function renderFormTags() {
  $('#formTags').innerHTML = state.tags.map((t) => `
    <button type="button" class="tag-pick ${form.tags.has(t.id) ? 'active' : ''}" style="--tag:${esc(t.color)}"
      data-tag="${esc(t.id)}" aria-pressed="${form.tags.has(t.id)}"><i class="dot"></i>${esc(t.name)}</button>`).join('');
  $('#formTagSummary').innerHTML = state.tags.filter((t) => form.tags.has(t.id)).map((t) => tagChip(t)).join('');
  $('#tagStepTitle').textContent = form.cambiando
    ? 'Elige una o más etiquetas y toca «Listo»'
    : 'Elige la etiqueta';
  updateSaveButton();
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
  // Un lugar ya guardado tiene su etiqueta: se abre directo en el paso 2.
  form.cambiando = false;
  goToStep(form.tags.size ? 2 : 1);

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
  const base = form.editing || {
    id: newId(),
    territory: state.territory,
    createdBy: state.name,
    createdAt: now,
  };
  const record = {
    ...base,
    lat: form.lat,
    lng: form.lng,
    accuracy: form.manual ? null : (form.accuracy ?? null),
    manual: form.manual,
    address: cleanText($('#addressInput').value, 200),
    notes: cleanText($('#notesInput').value, 1000),
    tags: [...form.tags],
    updatedAt: now,
  };
  try {
    await db.put('places', record);
  } catch (e) {
    toast(`No se pudo guardar: ${e.message}`);
    return;
  }
  const i = state.places.findIndex((p) => p.id === record.id);
  if (i >= 0) state.places[i] = record;
  else state.places.push(record);
  closePlaceDialog();
  render();
  toast(form.editing ? 'Cambios guardados' : 'Ubicación guardada');
  askPersist();
}

async function deletePlace() {
  const p = form.editing;
  if (!p || !confirm('¿Eliminar esta ubicación? No se puede deshacer.')) return;
  await db.remove('places', p.id);
  state.places = state.places.filter((x) => x.id !== p.id);
  closePlaceDialog();
  render();
  toast('Ubicación eliminada');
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
  const ids = territoryPlaces().map((p) => p.id);
  const msg = ids.length
    ? `¿Borrar el territorio ${t} con ${plural(ids.length, 'lugar', 'lugares')} de este celular?\n\nAsegúrate de haberlo compartido antes. No se puede deshacer.`
    : `¿Quitar el territorio ${t}?`;
  if (!confirm(msg)) return;
  await db.removeMany('places', ids);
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
  const places = visiblePlaces();
  if (!places.length) {
    toast('No hay ubicaciones para compartir en este territorio.');
    return;
  }
  const filterTag = state.tagsById.get(state.filter);
  const filterLabel = state.filter === FILTER_NONE ? 'Sin etiqueta' : filterTag?.name;
  $('#shareSummary').innerHTML = `<strong>Territorio ${esc(state.territory)}</strong> · ${plural(places.length, 'lugar', 'lugares')}` +
    (filterLabel ? `<br><span class="muted small">Solo los de la etiqueta “${esc(filterLabel)}”. Elige “Todas” para enviar todo.</span>` : '');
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
    '• iPhone: ábrela en Safari, toca Compartir → "Agregar a inicio".',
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
  shareFile(`ubicaciones-${fileDate()}.csv`, csv, 'Ubicaciones (CSV)', 'text/csv');
}

function shareTerritoryFile() {
  const places = visiblePlaces();
  const data = buildExport({ places, tagsById: state.tagsById, exportedBy: state.name, territory: state.territory });
  shareFile(
    `territorio-${state.territory}-${fileDate()}.txt`.replace(/[^\w.-]+/g, '_'),
    JSON.stringify(data),
    `Territorio ${state.territory} (${plural(places.length, 'lugar', 'lugares')})`,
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
  shareFile(`respaldo-ubicaciones-${fileDate()}.txt`, JSON.stringify(data), 'Respaldo de ubicaciones');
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
    for (const p of placesToPut) byId.set(p.id, p);
    state.places = [...byId.values()];

    const territories = [...new Set(incoming.places.map((p) => p.territory))].sort(compareTerritories);
    if (territories.length === 1 && territories[0] !== state.territory) setTerritory(territories[0]);
    else render();

    const parts = [];
    if (stats.added) parts.push(plural(stats.added, 'nueva', 'nuevas'));
    if (stats.updated) parts.push(plural(stats.updated, 'actualizada', 'actualizadas'));
    if (stats.unchanged) parts.push(`${stats.unchanged} ya estaban`);
    if (incoming.invalid) parts.push(`${incoming.invalid} con errores`);
    const from = incoming.exportedBy ? ` de ${incoming.exportedBy}` : '';
    toast(`Importado${from}: ${parts.join(', ') || 'sin ubicaciones'}. Territorio(s): ${territories.join(', ') || '—'}`, 5000);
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
    $('#installText').innerHTML = 'En iPhone: abre esta página en <strong>Safari</strong>, toca el botón <strong>Compartir</strong> y luego <strong>“Agregar a inicio”</strong>.';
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
    if (edit) openPlaceDialog(state.places.find((p) => p.id === edit.dataset.edit));
    else if (show) focusPlace(show.dataset.show);
  });

  // Cerrar diálogos con su botón ✕
  for (const btn of document.querySelectorAll('[data-close]')) {
    btn.addEventListener('click', () => btn.closest('dialog').close());
  }
  for (const id of ['#territoryDialog', '#shareDialog', '#tagDialog']) closeOnBackdrop($(id));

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
    if (!name) return;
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
    if (!name) return;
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
  if (seccionActual() !== 'no-en-casa' || $('#welcomeDialog').open) return;
  $('#welcomeName').value = state.name;
  welcomePick = DISPONIBLES.includes(state.territory) ? state.territory : '';
  $('#welcomeGrid').innerHTML = territoryGridHtml(welcomePick, placeCounts());
  $('#welcomeDialog').showModal();
}

function onSectionChange(section) {
  if (section !== 'no-en-casa') return;
  switchView(state.view); // el mapa se vuelve a acomodar al mostrarse
  showWelcomeIfNeeded();
}

async function init() {
  localStorage.removeItem('extraTerritories'); // lista de territorios escritos a mano (ya no se usa)
  bindEvents();
  initSecciones(onSectionChange);
  setupOnlineBadge();
  setupInstall();
  setupShareApp();
  try {
    await loadData();
  } catch (e) {
    toast(`Error al abrir los datos: ${e.message}`, 8000);
  }
  switchView('list');
  render();
  await importSharedFiles();
  showWelcomeIfNeeded();
  setupServiceWorker();
}

init();
