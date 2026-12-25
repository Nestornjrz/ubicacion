// Historial de visitas de cada casa. Lógica pura: no depende del navegador.
//
// Cada lugar guarda `visits`: [{ id, at, by, result, notes }]. Las visitas no se modifican ni se
// borran: al combinar archivos de distintos celulares se suman (por id), así no se pierde ninguna.
// El estado de la casa sale de la última visita:
// - 'no-en-casa'      → pendiente (hay que volver);
// - 'atendio'         → cerrada;
// - 'quiere-estudio'  → cerrada, y la casa pasa a "Quiere estudio";
// - 'ronda-cerrada'   → el encargado cerró la ronda del territorio con la casa todavía
//                       pendiente: queda como historial. Si en otra ronda se vuelve a marcar
//                       como "No en casa", su historial sigue y vuelve a estar pendiente.
//
// Un lugar dado de baja no se borra: queda marcado (`eliminado`, o `unidoA` si se unió con otra
// casa repetida) para que la baja llegue también a los otros celulares al compartir.

import { distanciaM } from './gps.js';

export const NO_EN_CASA = 'no-en-casa';
export const ATENDIO = 'atendio';
export const QUIERE_ESTUDIO = 'quiere-estudio';
export const RONDA_CERRADA = 'ronda-cerrada';
export const NO_ATIENDE = 'no-atiende'; // etiqueta fija
export const RESULTADOS = [NO_EN_CASA, ATENDIO, QUIERE_ESTUDIO, RONDA_CERRADA];
export const MISMA_CASA_M = 20; // dos "No en casa" a menos de esto pueden ser la misma casa

const MAX_VISITAS = 300;

export function esInicio(v) {
  return String(v.id).endsWith('#inicio');
}

// La primera visita sale del propio registro del lugar. Su id fijo evita que dos celulares
// que pasan el mismo lugar a este formato creen dos primeras visitas distintas.
function visitaInicial(p) {
  return { id: `${p.id}#inicio`, at: p.createdAt, by: p.createdBy || '', result: NO_EN_CASA, notes: '' };
}

function ordenar(visits) {
  return [...visits].sort((a, b) => String(a.at).localeCompare(String(b.at)) || String(a.id).localeCompare(String(b.id)));
}

export function activo(p) {
  return !p.eliminado && !p.unidoA;
}

export function ultimaVisita(p) {
  const v = p.visits || [];
  return v.length ? v[v.length - 1] : null;
}

// null (sin historial), 'pendiente', 'atendio', 'quiere-estudio' o 'ronda-cerrada'.
export function estadoVisitas(p) {
  const u = ultimaVisita(p);
  if (!u) return null;
  return u.result === NO_EN_CASA ? 'pendiente' : u.result;
}

export function pendiente(p) {
  return estadoVisitas(p) === 'pendiente';
}

// Cuántos "No en casa" pendientes hay en cada territorio: Map territorio → cantidad.
export function pendientesPorTerritorio(places) {
  const n = new Map();
  for (const p of places) if (activo(p) && pendiente(p)) n.set(p.territory, (n.get(p.territory) || 0) + 1);
  return n;
}

// Atendida: ya no hay que volver. Se oculta de las listas salvo en el filtro "Atendidos".
export function atendido(p) {
  return estadoVisitas(p) === ATENDIO;
}

// Quedó pendiente al cerrar la ronda: es historial. Se ve solo con el filtro "Ronda cerrada".
export function rondaCerrada(p) {
  return estadoVisitas(p) === RONDA_CERRADA;
}

export function mismoDia(a, b) {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

// Visitas hechas en el día de `now` (hora del celular). No cuentan el registro ni el cierre de ronda.
export function visitasDelDia(p, now = new Date()) {
  return (p.visits || []).filter((v) => !esInicio(v) && v.result !== RONDA_CERRADA && mismoDia(v.at, now));
}

// Cierra la ronda de un territorio: cada "No en casa" pendiente recibe una visita "ronda cerrada".
// Devuelve los lugares que cambiaron. Las visitas tienen id fijo, así que cerrar dos veces en el
// mismo instante no las repite.
export function cerrarRonda(places, territory, by, now = new Date()) {
  const at = new Date(now).toISOString();
  return places
    .filter((p) => p.territory === territory && activo(p) && pendiente(p))
    .map((p) => agregarVisita(p, { id: `${p.id}#ronda#${at}`, at, by: by || '', result: RONDA_CERRADA, notes: '' }, now));
}

// Último cierre de ronda de un territorio: { at, by } o null.
export function ultimaRonda(places, territory) {
  let ultima = null;
  for (const p of places) {
    if (p.territory !== territory) continue;
    for (const v of p.visits || []) {
      if (v.result === RONDA_CERRADA && (!ultima || v.at > ultima.at)) ultima = { at: v.at, by: v.by };
    }
  }
  return ultima;
}

// Visitas registradas después de la primera (la del registro del lugar).
export function visitasReales(p) {
  return (p.visits || []).filter((v) => !esInicio(v));
}

// Deja el lugar coherente: ordena las visitas, crea la primera si es un "No en casa" sin historial
// y ajusta las etiquetas según la última visita.
export function normalizarLugar(p) {
  const tags = new Set(p.tags || []);
  let visits = Array.isArray(p.visits) ? p.visits : [];
  if (!visits.length && tags.has(NO_EN_CASA) && activo(p)) visits = [visitaInicial(p)];
  visits = ordenar(visits);
  const u = visits[visits.length - 1];
  if (u) {
    if (u.result === NO_EN_CASA) tags.add(NO_EN_CASA);
    else tags.delete(NO_EN_CASA);
    if (u.result === QUIERE_ESTUDIO) tags.add(QUIERE_ESTUDIO);
  }
  return { ...p, visits, tags: [...tags] };
}

export function agregarVisita(p, visita, now = new Date()) {
  return normalizarLugar({ ...p, visits: [...(p.visits || []), visita], updatedAt: new Date(now).toISOString() });
}

// Etiquetas que en el formulario no se pueden cambiar a mano porque las define el historial.
// Con solo la primera visita todavía se puede corregir la etiqueta.
export function etiquetasBloqueadas(p) {
  if (!p || !visitasReales(p).length) return new Set();
  const s = new Set([NO_EN_CASA]);
  if (ultimaVisita(p)?.result === QUIERE_ESTUDIO) s.add(QUIERE_ESTUDIO);
  return s;
}

function unirListas(a = [], b = []) {
  const byId = new Map();
  for (const v of [...a, ...b]) if (!byId.has(v.id)) byId.set(v.id, v);
  return [...byId.values()];
}

// Combina dos versiones del mismo lugar (mismo id): los datos de la más reciente y las visitas
// de las dos. La primera visita sigue a la versión más reciente (así se puede corregir una
// etiqueta "No en casa" puesta por error). Las bajas no se deshacen.
export function combinarLugar(actual, entrante) {
  if (!actual) {
    const record = normalizarLugar(entrante);
    return { record, cambio: true, visitasNuevas: visitasReales(record).length };
  }
  const a = normalizarLugar(actual);
  const e = normalizarLugar(entrante);
  const masNuevo = String(e.updatedAt || '') > String(a.updatedAt || '');
  const base = masNuevo ? e : a;
  const inicio = base.visits.filter(esInicio);
  const visits = [...inicio, ...unirListas(a.visits.filter((v) => !esInicio(v)), e.visits.filter((v) => !esInicio(v)))];
  const record = normalizarLugar({
    ...base,
    visits: visits.slice(-MAX_VISITAS),
    eliminado: !!(a.eliminado || e.eliminado),
    unidoA: a.unidoA || e.unidoA || null,
  });
  // Solo cuentan las visitas registradas: la primera es el propio registro del lugar.
  const antes = new Set(a.visits.map((v) => v.id));
  const visitasNuevas = visitasReales(record).filter((v) => !antes.has(v.id)).length;
  const bajaNueva = (record.eliminado && !a.eliminado) || (!!record.unidoA && !a.unidoA);
  return { record, cambio: masNuevo || visitasNuevas > 0 || bajaNueva, visitasNuevas };
}

// Destino final de un lugar unido (por si se unió a otro que después también se unió).
function destino(byId, p) {
  let t = p;
  for (let i = 0; i < 10 && t?.unidoA; i++) t = byId.get(t.unidoA);
  return t && activo(t) ? t : null;
}

// Las visitas que quedaron en un lugar ya unido a otro (por ejemplo, registradas en un celular
// que todavía no sabía de la unión) pasan a la casa con la que se unió.
// Devuelve los lugares que cambiaron.
export function resolverUniones(places) {
  const byId = new Map(places.map((p) => [p.id, p]));
  const cambiados = new Map();
  for (const p of places) {
    if (!p.unidoA || !(p.visits || []).length) continue;
    const t = destino(byId, p);
    if (!t) continue;
    const nuevo = normalizarLugar({ ...t, visits: unirListas(t.visits, p.visits) });
    const vacio = { ...p, visits: [] };
    byId.set(t.id, nuevo);
    byId.set(p.id, vacio);
    cambiados.set(t.id, nuevo);
    cambiados.set(p.id, vacio);
  }
  return [...cambiados.values()];
}

// Une una casa repetida (`otro`) con la principal: suma visitas, completa la dirección y las
// observaciones, y deja a `otro` marcado como unido.
export function unirLugares(principal, otro, now = new Date()) {
  const at = new Date(now).toISOString();
  const notes = [principal.notes, otro.notes].filter(Boolean);
  const nuevo = normalizarLugar({
    ...principal,
    address: principal.address || otro.address || '',
    notes: [...new Set(notes)].join('\n').slice(0, 1000),
    tags: [...new Set([...(principal.tags || []), ...(otro.tags || [])])],
    visits: unirListas(principal.visits, otro.visits),
    updatedAt: at,
  });
  return { principal: nuevo, otro: { ...otro, visits: [], unidoA: principal.id, updatedAt: at } };
}

// Casas registradas cerca de un punto, de la más cercana a la más lejana.
export function lugaresCerca(places, lat, lng, radio = MISMA_CASA_M) {
  return places
    .filter(activo)
    .map((p) => ({ place: p, dist: distanciaM({ lat, lng }, p) }))
    .filter((x) => x.dist <= radio)
    .sort((a, b) => a.dist - b.dist);
}

// Solo las que tienen historial de visitas.
export function cercanos(places, lat, lng, radio = MISMA_CASA_M) {
  return lugaresCerca(places.filter((p) => (p.visits || []).length), lat, lng, radio);
}

// Al registrar una casa que ya estaba, la etiqueta elegida se anota como resultado de una visita:
// "No en casa" → sigue no en casa; "Quiere estudio" → quiere estudio; "No atiende" → atendió.
// Con otras etiquetas no hay visita: solo se suman a la casa.
export function resultadoDeEtiquetas(tags) {
  const t = new Set(tags);
  if (t.has(QUIERE_ESTUDIO)) return QUIERE_ESTUDIO;
  if (t.has(NO_EN_CASA)) return NO_EN_CASA;
  if (t.has(NO_ATIENDE)) return ATENDIO;
  return null;
}

// Anota en una casa ya registrada lo que se iba a registrar como casa nueva.
export function anotarEnCasa(p, { tags, by = '', notes = '', address = '', visitaId, now = new Date() }) {
  const at = new Date(now).toISOString();
  const result = resultadoDeEtiquetas(tags);
  // "No en casa" y "Quiere estudio" las define el historial; las demás etiquetas se suman.
  const otras = [...tags].filter((t) => t !== NO_EN_CASA && t !== QUIERE_ESTUDIO);
  const r = {
    ...p,
    tags: [...new Set([...(p.tags || []), ...otras])],
    address: p.address || address,
    updatedAt: at,
  };
  if (result) {
    r.visits = [...(p.visits || []), { id: visitaId, at, by, result, notes: String(notes).slice(0, 500) }];
  } else if (notes) {
    r.notes = [p.notes, notes].filter(Boolean).join('\n').slice(0, 1000);
  }
  return normalizarLugar(r);
}

// Lo que una persona hizo en el día: casas que registró y visitas que anotó. Lo más reciente primero.
export function actividadDelDia(places, by, now = new Date()) {
  const quien = String(by || '').trim();
  const items = [];
  for (const p of places) {
    if (!activo(p)) continue;
    const registrada = String(p.createdBy || '').trim() === quien && mismoDia(p.createdAt, now);
    const visitas = visitasDelDia(p, now).filter((v) => String(v.by || '').trim() === quien);
    if (!registrada && !visitas.length) continue;
    const ultima = [registrada ? p.createdAt : '', ...visitas.map((v) => v.at)].sort().at(-1);
    items.push({ place: p, registrada, visitas, ultima });
  }
  return items.sort((a, b) => String(b.ultima).localeCompare(String(a.ultima)));
}

export function claveParDuplicado(a, b) {
  return [a, b].sort().join('|');
}

// Pares de casas con historial que están tan cerca que pueden ser la misma.
// `ignorados`: claves de pares que alguien ya marcó como casas distintas.
export function posiblesDuplicados(places, ignorados = new Set(), radio = MISMA_CASA_M) {
  const lista = places.filter((p) => activo(p) && (p.visits || []).length)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const pares = [];
  for (let i = 0; i < lista.length; i++) {
    for (let j = i + 1; j < lista.length; j++) {
      const [a, b] = [lista[i], lista[j]];
      if (a.territory !== b.territory || ignorados.has(claveParDuplicado(a.id, b.id))) continue;
      const dist = distanciaM(a, b);
      if (dist <= radio) pares.push({ a, b, dist });
    }
  }
  return pares.sort((x, y) => x.dist - y.dist);
}

// Al importar: casas que llegaron (`nuevas`: sus ids) y que pueden ser una que ya estaba, marcada por
// otra persona. Las que marcó la misma persona no cuentan: son las vecinas de su recorrido.
export function repetidasAlImportar(places, nuevas, ignorados = new Set()) {
  const quien = (p) => String(p.createdBy || '').trim().toLowerCase();
  const territorios = new Set(places.filter((p) => nuevas.has(p.id)).map((p) => p.territory));
  return posiblesDuplicados(places.filter((p) => territorios.has(p.territory)), ignorados)
    .filter(({ a, b }) => nuevas.has(a.id) !== nuevas.has(b.id) && (!quien(a) || quien(a) !== quien(b)));
}

// Valida una visita que llega en un archivo. Devuelve null si no sirve.
export function limpiarVisita(v) {
  if (!v || typeof v !== 'object' || !v.id || !RESULTADOS.includes(v.result)) return null;
  if (typeof v.at !== 'string' || Number.isNaN(Date.parse(v.at))) return null;
  return {
    id: String(v.id).slice(0, 80),
    at: v.at,
    by: String(v.by ?? '').trim().slice(0, 60),
    result: v.result,
    notes: String(v.notes ?? '').trim().slice(0, 500),
  };
}

export function limpiarVisitas(list) {
  if (!Array.isArray(list)) return [];
  return list.map(limpiarVisita).filter(Boolean).slice(-MAX_VISITAS);
}
