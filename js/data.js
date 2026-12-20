// Lógica pura de datos: etiquetas, formato para compartir, exportar e importar.
// No depende del navegador, así que se puede probar con Node.

import {
  activo, combinarLugar, resolverUniones, limpiarVisitas, estadoVisitas, ultimaVisita, esInicio,
} from './visitas.js';

export const APP_ID = 'ubicaciones-territorio';
// Los archivos de la app de los territorios nuevos (Los Manantiales) no se importan aquí.
export const APP_NUEVA = 'territorio-nuevo';
// 2: cada lugar lleva su historial de visitas y las bajas (eliminado / unido a otra casa).
// 3: las visitas pueden ser "ronda cerrada". Una app anterior las descartaría y mostraría esas
//    casas como pendientes, por eso pide actualizar.
export const EXPORT_VERSION = 3;

export const FIXED_TAGS = [
  { id: 'no-en-casa', name: 'No en casa', color: '#d98b00', fixed: true },
  { id: 'no-atiende', name: 'No atiende', color: '#c62828', fixed: true },
  { id: 'quiere-estudio', name: 'Quiere estudio', color: '#2e7d32', fixed: true },
];

export const CUSTOM_COLORS = [
  '#1565c0', '#6a1b9a', '#00838f', '#ad1457',
  '#ef6c00', '#558b2f', '#4e342e', '#546e7a',
];

// Orden de prioridad para el color del punto en el mapa.
const PRIORITY = ['no-atiende', 'quiere-estudio', 'no-en-casa'];
const FIXED_ORDER = FIXED_TAGS.map((t) => t.id);

// Etiquetas fijas que cambiaron: "No visitar" (id 'no-visitar') ahora es "No atiende".
// Id anterior → id nuevo, y nombre anterior → id nuevo para importar archivos viejos.
const RENAMED_FIXED_IDS = new Map([['no-visitar', 'no-atiende']]);
const FORMER_FIXED_NAMES = new Map([['no visitar', 'no-atiende']]);

// Al abrir la app: quita las etiquetas fijas con id anterior que quedaron guardadas
// y pasa los lugares que las tuvieran a la etiqueta nueva.
export function migrateRenamedTags(storedTags, places) {
  const tagIdsToRemove = storedTags.filter((t) => RENAMED_FIXED_IDS.has(t.id)).map((t) => t.id);
  const placesToPut = places
    .filter((p) => (p.tags || []).some((id) => RENAMED_FIXED_IDS.has(id)))
    .map((p) => ({ ...p, tags: [...new Set(p.tags.map((id) => RENAMED_FIXED_IDS.get(id) || id))] }));
  return { tagIdsToRemove, placesToPut };
}

export function newId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}

export function normName(s) {
  return String(s ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('es');
}

export function cleanText(s, max = 500) {
  return String(s ?? '').trim().slice(0, max);
}

export function cleanTerritory(s) {
  return String(s ?? '').trim().replace(/\s+/g, ' ').slice(0, 20);
}

export function compareTerritories(a, b) {
  return String(a).localeCompare(String(b), 'es', { numeric: true, sensitivity: 'base' });
}

export function isValidColor(c) {
  return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
}

export function sortTags(tags) {
  return [...tags].sort((a, b) => {
    const ia = FIXED_ORDER.indexOf(a.id);
    const ib = FIXED_ORDER.indexOf(b.id);
    if (ia !== -1 || ib !== -1) {
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    }
    return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
  });
}

export function placeTags(place, tagsById) {
  return sortTags((place.tags || []).filter((id) => tagsById.has(id)).map((id) => tagsById.get(id)));
}

export function primaryTag(place, tagsById) {
  const ids = place.tags || [];
  for (const id of PRIORITY) {
    if (ids.includes(id) && tagsById.has(id)) return tagsById.get(id);
  }
  for (const id of ids) {
    if (tagsById.has(id)) return tagsById.get(id);
  }
  return null;
}

export function mapsUrl(lat, lng) {
  return `https://maps.google.com/?q=${Number(lat).toFixed(6)},${Number(lng).toFixed(6)}`;
}

const pad = (n) => String(n).padStart(2, '0');

export function fmtDate(value) {
  const d = new Date(value);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function fmtDateTime(value) {
  const d = new Date(value);
  return `${fmtDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

// "mar 10/12 09:30": con el día de la semana se ve si conviene ir otro día u otra hora.
export function fmtDiaHora(value) {
  const d = new Date(value);
  return `${DIAS[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const RESULTADO_TEXTO = {
  'no-en-casa': 'Sigue no en casa',
  atendio: 'Atendió',
  'quiere-estudio': 'Quiere estudio',
  'ronda-cerrada': 'Ronda cerrada',
};

export function textoVisita(v) {
  return esInicio(v) ? 'No en casa (registro)' : RESULTADO_TEXTO[v.result] || v.result;
}

// Resumen del historial en una línea: "Pendiente · 3 visitas · última mar 10/12 09:30 (Juan)".
export function resumenVisitas(p) {
  const estado = estadoVisitas(p);
  if (!estado) return '';
  const u = ultimaVisita(p);
  const quien = u.by ? ` (${u.by})` : '';
  if (estado === 'pendiente') {
    return `Pendiente · ${plural(p.visits.length, 'visita', 'visitas')} · última ${fmtDiaHora(u.at)}${quien}`;
  }
  return `${RESULTADO_TEXTO[estado]} el ${fmtDiaHora(u.at)}${quien} · ${plural(p.visits.length, 'visita', 'visitas')}`;
}

export function fileDate(value = new Date()) {
  const d = new Date(value);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

// Nombre de archivo para compartir. Lleva al final quién lo envía y "oldTerr", porque la app de los
// territorios nuevos arma los nombres igual y en WhatsApp los dos archivos se confundían.
export const SUFIJO_APP = 'oldTerr';

// Acentos y signos fuera: WhatsApp y los celulares manejan mejor un nombre simple.
export function paraNombreArchivo(s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w.-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 30);
}

// Todos los archivos que salen de la app: base-fecha-quien-oldTerr.ext
// (sin el nombre, si el publicador no lo puso).
export function nombreArchivo(base, { sharedBy = '', ext = 'txt', now = new Date() } = {}) {
  const partes = [base, fileDate(now), sharedBy, SUFIJO_APP];
  return `${partes.map(paraNombreArchivo).filter(Boolean).join('-')}.${ext}`;
}

// territorio-7-2026-12-20-Nestor-oldTerr.txt
export function nombreArchivoTerritorio({ territory, sharedBy, now = new Date() }) {
  return nombreArchivo(`territorio-${paraNombreArchivo(territory)}`, { sharedBy, now });
}

// Texto pensado para leerse en WhatsApp (*negrita*).
export function buildShareText({ territory, places, tagsById, sharedBy, now = new Date() }) {
  const sorted = [...places].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const lines = [`*Territorio ${territory}*`];
  if (sharedBy) lines.push(`Compartido por: ${sharedBy}`);
  lines.push(`${fmtDate(now)} · ${plural(sorted.length, 'lugar', 'lugares')}`);

  const counts = new Map();
  for (const p of sorted) {
    for (const id of new Set(p.tags || [])) {
      if (tagsById.has(id)) counts.set(id, (counts.get(id) || 0) + 1);
    }
  }
  if (counts.size) {
    lines.push('');
    lines.push(
      sortTags([...counts.keys()].map((id) => tagsById.get(id)))
        .map((t) => `${t.name}: ${counts.get(t.id)}`)
        .join(' · '),
    );
  }

  sorted.forEach((p, i) => {
    const names = placeTags(p, tagsById).map((t) => t.name);
    lines.push('');
    const estado = estadoVisitas(p);
    lines.push(`*${i + 1}.* ${names.length ? names.join(', ') : (estado === 'atendio' || estado === 'ronda-cerrada' ? RESULTADO_TEXTO[estado] : 'Sin etiqueta')}`);
    if (p.address) lines.push(`📍 ${p.address}`);
    if (p.notes) lines.push(`📝 ${p.notes}`);
    lines.push(`👤 ${p.createdBy || 'Sin nombre'} · ${fmtDateTime(p.createdAt)}`);
    if (estado) {
      const u = ultimaVisita(p);
      lines.push(`🕓 ${resumenVisitas(p)}${u.notes ? `: ${u.notes}` : ''}`);
    }
    lines.push(mapsUrl(p.lat, p.lng));
  });
  return lines.join('\n');
}

// Separadores para el CSV según el idioma del celular: donde el decimal es coma
// (es-ES, es-AR, es-PY…) Excel y Power BI esperan ";" entre columnas.
export function csvSettings(locale) {
  let decimal = '.';
  try {
    decimal = new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === 'decimal')?.value || '.';
  } catch { /* idioma desconocido */ }
  return { decimal, sep: decimal === ',' ? ';' : ',' };
}

function localDateTime(value) {
  const d = new Date(value);
  return `${fileDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// CSV para Excel / Power BI: una fila por lugar y una columna Sí/No por etiqueta.
export function buildCsv({ places, tags, tagsById, decimal = '.', sep = ',' }) {
  const tagCols = sortTags(tags);
  const yes = (b) => (b ? 'Sí' : 'No');
  const num = (n, digits) => (n == null || !Number.isFinite(Number(n)) ? '' : Number(n).toFixed(digits).replace('.', decimal));
  // Evita que Excel interprete como fórmula un texto que empieza con = + - @
  const text = (s) => {
    const v = String(s ?? '');
    return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  };
  const cell = (v) => {
    const s = String(v);
    return s.includes(sep) || /["\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const header = [
    'Territorio', 'Etiquetas', ...tagCols.map((t) => t.name),
    'Dirección', 'Observaciones', 'Estado', 'Visitas', 'Última visita', 'Historial',
    'Latitud', 'Longitud', 'Precisión (m)', 'Ajustada a mano',
    'Registrado por', 'Fecha', 'Modificado', 'Google Maps', 'ID',
  ];
  const ESTADO = { pendiente: 'Pendiente', atendio: 'Atendió', 'quiere-estudio': 'Quiere estudio', 'ronda-cerrada': 'Ronda cerrada' };
  const sorted = places.filter(activo).sort((a, b) =>
    compareTerritories(a.territory, b.territory) || String(a.createdAt).localeCompare(String(b.createdAt)));
  const rows = sorted.map((p) => {
    const ids = new Set((p.tags || []).filter((id) => tagsById.has(id)));
    const visits = p.visits || [];
    const u = ultimaVisita(p);
    return [
      text(p.territory),
      text(placeTags(p, tagsById).map((t) => t.name).join(', ')),
      ...tagCols.map((t) => yes(ids.has(t.id))),
      text(p.address),
      text(p.notes),
      ESTADO[estadoVisitas(p)] || '',
      visits.length || '',
      u ? localDateTime(u.at) : '',
      text(visits.map((v) => `${localDateTime(v.at)} ${v.by}: ${textoVisita(v)}${v.notes ? ` (${v.notes})` : ''}`).join(' | ')),
      num(p.lat, 6),
      num(p.lng, 6),
      p.manual ? '' : num(p.accuracy, 0),
      yes(p.manual),
      text(p.createdBy),
      localDateTime(p.createdAt),
      localDateTime(p.updatedAt || p.createdAt),
      mapsUrl(p.lat, p.lng),
      p.id,
    ];
  });
  return '﻿' + [header.map((h) => cell(text(h))), ...rows.map((r) => r.map(cell))]
    .map((r) => r.join(sep)).join('\r\n') + '\r\n';
}

// Archivo para importar en otro celular. Las etiquetas viajan por nombre.
export function buildExport({ places, tagsById, exportedBy, territory = null, allTags = null, now = new Date() }) {
  const tagList = allTags
    ? allTags
    : [...new Set(places.flatMap((p) => p.tags || []))].filter((id) => tagsById.has(id)).map((id) => tagsById.get(id));
  return {
    app: APP_ID,
    version: EXPORT_VERSION,
    exportedAt: new Date(now).toISOString(),
    exportedBy: exportedBy || '',
    territory,
    tags: sortTags(tagList).map((t) => ({ name: t.name, color: t.color })),
    places: places.map((p) => ({
      id: p.id,
      territory: p.territory,
      lat: p.lat,
      lng: p.lng,
      accuracy: p.accuracy ?? null,
      manual: !!p.manual,
      address: p.address || '',
      notes: p.notes || '',
      tags: placeTags(p, tagsById).map((t) => t.name),
      createdBy: p.createdBy || '',
      createdAt: p.createdAt,
      updatedAt: p.updatedAt || p.createdAt,
      visits: p.visits || [],
      eliminado: !!p.eliminado,
      unidoA: p.unidoA || null,
    })),
  };
}

function validIso(s) {
  return typeof s === 'string' && !Number.isNaN(Date.parse(s));
}

export function parseImport(text) {
  let data;
  try {
    data = JSON.parse(String(text).replace(/^﻿/, ''));
  } catch {
    throw new Error('El archivo no se pudo leer. Asegúrate de elegir un archivo enviado desde esta app.');
  }
  if (data?.app === APP_NUEVA) {
    throw new Error('Este archivo es de la app Territorio Nuevo (los territorios nuevos de Los Manantiales). Ábrelo en esa app.');
  }
  if (!data || data.app !== APP_ID || !Array.isArray(data.places)) {
    throw new Error('Este archivo no es de la app de ubicaciones.');
  }
  if (Number(data.version) > EXPORT_VERSION) {
    throw new Error('El archivo viene de una versión más nueva de la app. Actualiza la app e inténtalo otra vez.');
  }

  const tags = (Array.isArray(data.tags) ? data.tags : [])
    .filter((t) => t && normName(t.name))
    .map((t) => ({ name: cleanText(t.name, 40), color: isValidColor(t.color) ? t.color : null }));

  let invalid = 0;
  const places = [];
  for (const p of data.places) {
    const lat = Number(p?.lat);
    const lng = Number(p?.lng);
    const territory = cleanTerritory(p?.territory);
    if (!p || !p.id || !territory || !Number.isFinite(lat) || !Number.isFinite(lng) ||
        Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      invalid++;
      continue;
    }
    const createdAt = validIso(p.createdAt) ? p.createdAt : new Date().toISOString();
    places.push({
      id: String(p.id).slice(0, 64),
      territory,
      lat,
      lng,
      accuracy: Number.isFinite(Number(p.accuracy)) && p.accuracy !== null ? Number(p.accuracy) : null,
      manual: !!p.manual,
      address: cleanText(p.address, 200),
      notes: cleanText(p.notes, 1000),
      tags: Array.isArray(p.tags) ? p.tags.map((n) => cleanText(n, 40)).filter(Boolean) : [],
      createdBy: cleanText(p.createdBy, 60),
      createdAt,
      updatedAt: validIso(p.updatedAt) ? p.updatedAt : createdAt,
      visits: limpiarVisitas(p.visits),
      eliminado: !!p.eliminado,
      unidoA: p.unidoA ? String(p.unidoA).slice(0, 64) : null,
    });
  }
  return { places, tags, invalid, exportedBy: cleanText(data.exportedBy, 60) };
}

// Une lo importado con lo que ya hay. Si un lugar ya existe (mismo id), se quedan los datos de
// la versión modificada más recientemente y las visitas de las dos (ver js/visitas.js).
// Cada lugar conserva su territorio: los territorios no se mezclan.
export function mergeImport({ existingPlaces, existingTags, incoming, now = new Date() }) {
  const tagByName = new Map(existingTags.map((t) => [normName(t.name), t]));
  const incomingColor = new Map(incoming.tags.map((t) => [normName(t.name), t.color]));
  const tagsToPut = [];
  let customCount = existingTags.filter((t) => !t.fixed).length;

  const resolveTag = (name) => {
    const key = normName(name);
    if (!key) return null;
    let tag = tagByName.get(key);
    if (!tag && FORMER_FIXED_NAMES.has(key)) {
      tag = existingTags.find((t) => t.id === FORMER_FIXED_NAMES.get(key));
    }
    if (!tag) {
      tag = {
        id: newId(),
        name: cleanText(name, 40),
        color: incomingColor.get(key) || CUSTOM_COLORS[customCount % CUSTOM_COLORS.length],
        fixed: false,
        createdAt: new Date(now).toISOString(),
      };
      customCount++;
      tagByName.set(key, tag);
      tagsToPut.push(tag);
    }
    return tag.id;
  };

  const byId = new Map(existingPlaces.map((p) => [p.id, p]));
  const changed = new Map();
  const stats = { added: 0, updated: 0, unchanged: 0, visits: 0, removed: 0 };

  for (const p of incoming.places) {
    const current = byId.get(p.id);
    // Las etiquetas se resuelven solo si hacen falta, para no crear etiquetas que no se usan.
    const withTags = () => ({ ...p, tags: [...new Set(p.tags.map(resolveTag).filter(Boolean))] });
    const entrante = current && String(p.updatedAt) <= String(current.updatedAt || '')
      ? { ...p, tags: current.tags || [] } // sus datos no ganan: solo aportan visitas y bajas
      : withTags();
    const { record, cambio, visitasNuevas } = combinarLugar(current, entrante);
    if (!cambio) {
      stats.unchanged++;
      continue;
    }
    changed.set(record.id, record);
    byId.set(record.id, record);
    if (!current) {
      if (activo(record)) stats.added++;
      continue;
    }
    if (activo(current) && !activo(record)) stats.removed++;
    else stats.updated++;
    stats.visits += visitasNuevas;
  }

  for (const r of resolverUniones([...byId.values()])) changed.set(r.id, r);

  return { placesToPut: [...changed.values()], tagsToPut, stats };
}
