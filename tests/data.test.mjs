// Ejecutar con: node --test tests/data.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FIXED_TAGS, buildShareText, buildExport, parseImport, mergeImport,
  compareTerritories, primaryTag, mapsUrl,
} from '../js/data.js';

const custom = { id: 'c1', name: 'Revisita', color: '#1565c0', fixed: false };
const tags = [...FIXED_TAGS, custom];
const tagsById = new Map(tags.map((t) => [t.id, t]));

const places = [
  {
    id: 'p2', territory: '12', lat: -25.3, lng: -57.6, accuracy: 8, address: 'Calle 5 #120',
    notes: 'Volver el sábado', tags: ['quiere-estudio', 'c1'], createdBy: 'Ana',
    createdAt: '2026-12-07T10:30:00.000Z', updatedAt: '2026-12-07T10:30:00.000Z',
  },
  {
    id: 'p1', territory: '12', lat: -25.31, lng: -57.61, accuracy: 12, address: '',
    notes: '', tags: ['no-en-casa', 'borrada'], createdBy: 'Ana',
    createdAt: '2026-12-07T10:00:00.000Z', updatedAt: '2026-12-07T10:00:00.000Z',
  },
];

test('el mensaje para WhatsApp lista los lugares en orden y con enlace de mapa', () => {
  const text = buildShareText({ territory: '12', places, tagsById, sharedBy: 'Ana', now: new Date(2026, 11, 7) });
  assert.match(text, /^\*Territorio 12\*\nCompartido por: Ana\n07\/12\/2026 · 2 lugares/);
  assert.match(text, /No en casa: 1 · Quiere estudio: 1 · Revisita: 1/);
  const first = text.indexOf('*1.* No en casa');
  const second = text.indexOf('*2.* Quiere estudio, Revisita');
  assert.ok(first > 0 && second > first, 'ordenados por fecha de registro');
  assert.ok(text.includes('📍 Calle 5 #120'));
  assert.ok(text.includes('📝 Volver el sábado'));
  assert.ok(text.includes(mapsUrl(-25.31, -57.61)));
  assert.ok(!text.includes('borrada'));
});

test('exportar e importar conserva los datos y las etiquetas por nombre', () => {
  const exported = buildExport({ places, tagsById, exportedBy: 'Ana', territory: '12' });
  assert.deepEqual(exported.tags.map((t) => t.name), ['No en casa', 'Quiere estudio', 'Revisita']);
  const parsed = parseImport(JSON.stringify(exported));
  assert.equal(parsed.places.length, 2);
  assert.equal(parsed.invalid, 0);
  assert.deepEqual(parsed.places.find((p) => p.id === 'p2').tags, ['Quiere estudio', 'Revisita']);

  // Otro celular que no tiene la etiqueta "Revisita" pero sí una "REVISITA" con otro id.
  const otherTags = [...FIXED_TAGS, { id: 'x9', name: 'REVISITA', color: '#000000', fixed: false }];
  const { placesToPut, tagsToPut, stats } = mergeImport({ existingPlaces: [], existingTags: otherTags, incoming: parsed });
  assert.equal(tagsToPut.length, 0, 'reutiliza la etiqueta existente sin importar mayúsculas');
  assert.deepEqual(placesToPut.find((p) => p.id === 'p2').tags, ['quiere-estudio', 'x9']);
  assert.deepEqual(stats, { added: 2, updated: 0, unchanged: 0 });
});

test('importar crea etiquetas nuevas y respeta la versión más reciente', () => {
  const exported = buildExport({ places, tagsById, exportedBy: 'Ana' });
  const parsed = parseImport(JSON.stringify(exported));
  const existing = [
    { ...places[0], notes: 'versión local más nueva', updatedAt: '2026-12-08T00:00:00.000Z', tags: [] },
    { ...places[1], notes: 'versión local vieja', updatedAt: '2026-12-01T00:00:00.000Z', tags: [] },
  ];
  const { placesToPut, tagsToPut, stats } = mergeImport({ existingPlaces: existing, existingTags: FIXED_TAGS, incoming: parsed });
  assert.deepEqual(stats, { added: 0, updated: 1, unchanged: 1 });
  assert.equal(placesToPut.length, 1);
  assert.equal(placesToPut[0].id, 'p1');
  assert.equal(tagsToPut.length, 0, 'p2 no se actualizó, así que no hace falta crear Revisita');

  const fresh = mergeImport({ existingPlaces: [], existingTags: FIXED_TAGS, incoming: parsed });
  assert.equal(fresh.tagsToPut.length, 1);
  assert.equal(fresh.tagsToPut[0].name, 'Revisita');
  assert.equal(fresh.tagsToPut[0].color, '#1565c0');
});

test('importar rechaza archivos ajenos y descarta lugares inválidos', () => {
  assert.throws(() => parseImport('hola'), /no se pudo leer/);
  assert.throws(() => parseImport('{"app":"otra","places":[]}'), /no es de la app/);
  const bad = {
    app: 'ubicaciones-territorio', version: 1, tags: [],
    places: [
      { id: 'a', territory: '3', lat: 200, lng: 0 },
      { id: 'b', territory: '', lat: 1, lng: 1 },
      { id: 'c', territory: '3', lat: '1.5', lng: '2.5', tags: ['X'] },
    ],
  };
  const parsed = parseImport('﻿' + JSON.stringify(bad));
  assert.equal(parsed.invalid, 2);
  assert.equal(parsed.places[0].lat, 1.5);
});

test('territorios se ordenan como números', () => {
  assert.deepEqual(['10', '2', '1', '21A', '3'].sort(compareTerritories), ['1', '2', '3', '10', '21A']);
});

test('el color del punto prioriza "No visitar"', () => {
  const p = { tags: ['no-en-casa', 'c1', 'no-visitar'] };
  assert.equal(primaryTag(p, tagsById).id, 'no-visitar');
  assert.equal(primaryTag({ tags: ['c1'] }, tagsById).id, 'c1');
  assert.equal(primaryTag({ tags: [] }, tagsById), null);
});
