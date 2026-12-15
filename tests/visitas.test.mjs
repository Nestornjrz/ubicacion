// Ejecutar con: node --test tests/visitas.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizarLugar, agregarVisita, combinarLugar, resolverUniones, unirLugares, cercanos,
  posiblesDuplicados, claveParDuplicado, estadoVisitas, atendido, activo, etiquetasBloqueadas,
  limpiarVisitas, visitasReales,
} from '../js/visitas.js';

const casa = (extra = {}) => ({
  id: 'c1', territory: '12', lat: -25.3, lng: -57.6, address: '', notes: '',
  tags: ['no-en-casa'], createdBy: 'Ana',
  createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z',
  ...extra,
});
const visita = (id, at, result = 'no-en-casa', by = 'Luis', notes = '') => ({ id, at, by, result, notes });

test('un "No en casa" sin historial recibe su primera visita; los demás lugares no', () => {
  const n = normalizarLugar(casa());
  assert.deepEqual(n.visits, [visita('c1#inicio', '2026-12-01T10:00:00.000Z', 'no-en-casa', 'Ana')]);
  assert.equal(estadoVisitas(n), 'pendiente');
  assert.deepEqual(normalizarLugar(casa({ tags: ['quiere-estudio'] })).visits, []);
  assert.equal(estadoVisitas(normalizarLugar(casa({ tags: ['quiere-estudio'] }))), null);
  assert.deepEqual(normalizarLugar(casa({ eliminado: true })).visits, [], 'una baja no recibe visitas');
  // Normalizar dos veces da lo mismo.
  assert.deepEqual(normalizarLugar(n), n);
});

test('la última visita define el estado y las etiquetas', () => {
  let p = normalizarLugar(casa({ tags: ['no-en-casa', 'c9'] }));
  p = agregarVisita(p, visita('v1', '2026-12-05T10:00:00.000Z'), '2026-12-05T10:00:00.000Z');
  assert.equal(estadoVisitas(p), 'pendiente');
  assert.equal(p.updatedAt, '2026-12-05T10:00:00.000Z');

  const atendida = agregarVisita(p, visita('v2', '2026-12-08T10:00:00.000Z', 'atendio'));
  assert.equal(estadoVisitas(atendida), 'atendio');
  assert.ok(atendido(atendida));
  assert.deepEqual(atendida.tags, ['c9'], 'deja de ser "No en casa" y conserva las otras etiquetas');

  const estudio = agregarVisita(p, visita('v2', '2026-12-08T10:00:00.000Z', 'quiere-estudio'));
  assert.equal(estadoVisitas(estudio), 'quiere-estudio');
  assert.ok(!atendido(estudio));
  assert.deepEqual(estudio.tags.sort(), ['c9', 'quiere-estudio']);

  // Una visita registrada con fecha anterior se ordena por fecha, no por llegada.
  const tarde = agregarVisita(atendida, visita('v0', '2026-12-03T10:00:00.000Z'));
  assert.deepEqual(tarde.visits.map((v) => v.id), ['c1#inicio', 'v0', 'v1', 'v2']);
  assert.equal(estadoVisitas(tarde), 'atendio');
});

test('las etiquetas que define el historial se bloquean en el formulario', () => {
  const p = normalizarLugar(casa());
  assert.equal(etiquetasBloqueadas(p).size, 0, 'con solo el registro todavía se puede corregir');
  const v = agregarVisita(p, visita('v1', '2026-12-05T10:00:00.000Z'));
  assert.deepEqual([...etiquetasBloqueadas(v)], ['no-en-casa']);
  const e = agregarVisita(v, visita('v2', '2026-12-06T10:00:00.000Z', 'quiere-estudio'));
  assert.deepEqual([...etiquetasBloqueadas(e)].sort(), ['no-en-casa', 'quiere-estudio']);
  assert.equal(etiquetasBloqueadas(null).size, 0);
});

test('combinar suma las visitas de los dos celulares sin repetirlas', () => {
  const base = normalizarLugar(casa());
  const mio = agregarVisita(base, visita('a1', '2026-12-05T10:00:00.000Z', 'no-en-casa', 'Ana'), '2026-12-05T10:00:00.000Z');
  const suyo = agregarVisita(base, visita('l1', '2026-12-06T10:00:00.000Z', 'atendio', 'Luis', 'La hija'), '2026-12-06T10:00:00.000Z');
  const { record, cambio, visitasNuevas } = combinarLugar(mio, suyo);
  assert.ok(cambio);
  assert.equal(visitasNuevas, 1);
  assert.deepEqual(record.visits.map((v) => v.id), ['c1#inicio', 'a1', 'l1']);
  assert.equal(estadoVisitas(record), 'atendio');

  // Al revés da lo mismo, y repetir no cambia nada.
  assert.deepEqual(combinarLugar(suyo, mio).record.visits, record.visits);
  const otra = combinarLugar(record, suyo);
  assert.equal(otra.cambio, false);
  assert.equal(otra.visitasNuevas, 0);
});

test('los datos salen de la versión más nueva y las visitas se suman igual', () => {
  const viejo = normalizarLugar(casa({ address: 'vieja' }));
  const nuevo = { ...viejo, address: 'Calle 5', updatedAt: '2026-12-09T00:00:00.000Z' };
  const conVisita = agregarVisita(viejo, visita('v1', '2026-12-04T10:00:00.000Z'), '2026-12-04T10:00:00.000Z');
  const r = combinarLugar(conVisita, nuevo).record;
  assert.equal(r.address, 'Calle 5');
  assert.deepEqual(r.visits.map((v) => v.id), ['c1#inicio', 'v1']);
});

test('una etiqueta "No en casa" corregida en otro celular quita la primera visita', () => {
  const mal = normalizarLugar(casa());
  const corregido = { ...casa({ tags: ['quiere-estudio'], updatedAt: '2026-12-02T00:00:00.000Z' }), visits: [] };
  const r = combinarLugar(mal, corregido).record;
  assert.deepEqual(r.visits, []);
  assert.deepEqual(r.tags, ['quiere-estudio']);
  // Y una versión vieja que llega después no la vuelve a poner.
  assert.deepEqual(combinarLugar(r, mal).record.visits, []);
});

test('las bajas no se deshacen al combinar', () => {
  const p = normalizarLugar(casa());
  const baja = { ...p, eliminado: true, updatedAt: '2026-12-02T00:00:00.000Z' };
  const editadoDespues = { ...p, notes: 'otra cosa', updatedAt: '2026-12-03T00:00:00.000Z' };
  const r = combinarLugar(baja, editadoDespues);
  assert.ok(!activo(r.record));
  const r2 = combinarLugar(p, baja);
  assert.ok(r2.cambio);
  assert.ok(r2.record.eliminado);
});

test('unir casas repetidas: queda una con todas las visitas', () => {
  const a = agregarVisita(normalizarLugar(casa({ address: '', notes: 'portón verde' })), visita('a1', '2026-12-04T10:00:00.000Z'));
  const b = normalizarLugar(casa({ id: 'c2', address: 'Calle 5', createdBy: 'Luis', createdAt: '2026-12-02T10:00:00.000Z' }));
  const { principal, otro } = unirLugares(a, b, '2026-12-10T00:00:00.000Z');
  assert.equal(principal.id, 'c1');
  assert.equal(principal.address, 'Calle 5', 'completa la dirección que faltaba');
  assert.equal(principal.notes, 'portón verde');
  assert.deepEqual(principal.visits.map((v) => v.id), ['c1#inicio', 'c2#inicio', 'a1']);
  assert.equal(otro.unidoA, 'c1');
  assert.deepEqual(otro.visits, []);
  assert.ok(!activo(otro));
  assert.equal(principal.updatedAt, '2026-12-10T00:00:00.000Z');
});

test('una visita que llega a una casa ya unida pasa a la casa con la que se unió', () => {
  const a = normalizarLugar(casa());
  const b = normalizarLugar(casa({ id: 'c2' }));
  const { principal, otro } = unirLugares(a, b, '2026-12-10T00:00:00.000Z');
  // Otro celular, que no sabía de la unión, registró una visita en c2.
  const c2Ajeno = agregarVisita(b, visita('x1', '2026-12-11T10:00:00.000Z', 'atendio'));
  const c2 = combinarLugar(otro, c2Ajeno).record;
  assert.equal(c2.unidoA, 'c1');
  const cambiados = resolverUniones([principal, c2]);
  const c1 = cambiados.find((p) => p.id === 'c1');
  assert.ok(c1.visits.some((v) => v.id === 'x1'));
  assert.equal(estadoVisitas(c1), 'atendio');
  assert.deepEqual(cambiados.find((p) => p.id === 'c2').visits, []);
  // Sin visitas sueltas no hay nada que mover.
  assert.deepEqual(resolverUniones([c1, { ...c2, visits: [] }]), []);
});

test('casas cercanas y posibles repetidas', () => {
  const a = normalizarLugar(casa());
  const b = normalizarLugar(casa({ id: 'c2', lat: -25.30008, createdAt: '2026-12-02T10:00:00.000Z' })); // ~9 m
  const lejos = normalizarLugar(casa({ id: 'c3', lat: -25.301 })); // ~111 m
  const sinHistorial = casa({ id: 'c4', tags: ['quiere-estudio'] });
  const otroTerr = normalizarLugar(casa({ id: 'c5', territory: '13' }));
  const todos = [a, b, lejos, sinHistorial, otroTerr];

  const cerca = cercanos([b, lejos, normalizarLugar(sinHistorial)], -25.3, -57.6);
  assert.deepEqual(cerca.map((x) => x.place.id), ['c2']);
  assert.ok(cerca[0].dist > 8 && cerca[0].dist < 10);

  const pares = posiblesDuplicados(todos);
  assert.deepEqual(pares.map((x) => [x.a.id, x.b.id]), [['c1', 'c2']], 'el más viejo primero; otros territorios no');
  const ignorados = new Set([claveParDuplicado('c2', 'c1')]);
  assert.deepEqual(posiblesDuplicados(todos, ignorados), []);
  assert.deepEqual(posiblesDuplicados([a, { ...b, eliminado: true }]), [], 'las bajas no cuentan');
});

test('las visitas de un archivo se validan', () => {
  const lista = limpiarVisitas([
    visita('ok', '2026-12-01T10:00:00.000Z', 'atendio', '  Ana  ', ' nota '),
    { id: 'x', at: 'ayer', result: 'atendio' },
    { id: 'y', at: '2026-12-01T10:00:00.000Z', result: 'otra-cosa' },
    null,
    { at: '2026-12-01T10:00:00.000Z', result: 'atendio' },
  ]);
  assert.deepEqual(lista, [visita('ok', '2026-12-01T10:00:00.000Z', 'atendio', 'Ana', 'nota')]);
  assert.deepEqual(limpiarVisitas('nada'), []);
  assert.equal(visitasReales(normalizarLugar(casa())).length, 0);
});
