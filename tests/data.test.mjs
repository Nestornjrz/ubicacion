// Ejecutar con: node --test tests/data.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FIXED_TAGS, buildShareText, buildExport, parseImport, mergeImport, migrateRenamedTags,
  nombreArchivo, nombreArchivoTerritorio, paraNombreArchivo,
  compareTerritories, primaryTag, mapsUrl, buildCsv, csvSettings,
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
  assert.deepEqual(stats, { added: 2, updated: 0, unchanged: 0, visits: 0, removed: 0 });
  // El "No en casa" recibe su primera visita (el propio registro).
  assert.deepEqual(placesToPut.find((p) => p.id === 'p1').visits.map((v) => v.id), ['p1#inicio']);
  assert.deepEqual(placesToPut.find((p) => p.id === 'p2').visits, []);
});

test('el archivo v2 lleva el historial de visitas y las bajas', () => {
  const conHistorial = [
    {
      ...places[1],
      visits: [
        { id: 'p1#inicio', at: places[1].createdAt, by: 'Ana', result: 'no-en-casa', notes: '' },
        { id: 'v1', at: '2026-12-09T15:00:00.000Z', by: 'Luis', result: 'no-en-casa', notes: 'Perro bravo' },
      ],
    },
    { ...places[0], eliminado: true },
  ];
  const exported = buildExport({ places: conHistorial, tagsById, exportedBy: 'Luis', territory: '12' });
  assert.equal(exported.version, 3);
  const parsed = parseImport(JSON.stringify(exported));
  assert.deepEqual(parsed.places[0].visits.map((v) => [v.id, v.by, v.notes]), [
    ['p1#inicio', 'Ana', ''], ['v1', 'Luis', 'Perro bravo'],
  ]);
  assert.equal(parsed.places[1].eliminado, true);

  // Importarlo en el celular de Ana, que tiene p1 sin visitas y p2 activo.
  const r = mergeImport({ existingPlaces: places, existingTags: tags, incoming: parsed });
  assert.deepEqual(r.stats, { added: 0, updated: 1, unchanged: 0, visits: 1, removed: 1 });
  // Importarlo dos veces no cambia nada.
  const despues = places.map((p) => r.placesToPut.find((x) => x.id === p.id) || p);
  const otra = mergeImport({ existingPlaces: despues, existingTags: tags, incoming: parsed });
  assert.deepEqual(otra.stats, { added: 0, updated: 0, unchanged: 2, visits: 0, removed: 0 });
  assert.equal(otra.placesToPut.length, 0);
});

test('un archivo de la versión 1 se sigue leyendo; uno de una versión futura pide actualizar', () => {
  assert.throws(() => parseImport(JSON.stringify({ app: 'ubicaciones-territorio', version: 4, places: [] })), /más nueva/);
  const v1 = { app: 'ubicaciones-territorio', version: 1, tags: [], places: [{ id: 'a', territory: '3', lat: 1, lng: 1 }] };
  assert.equal(parseImport(JSON.stringify(v1)).places.length, 1);
});

test('importar crea etiquetas nuevas y respeta la versión más reciente', () => {
  const exported = buildExport({ places, tagsById, exportedBy: 'Ana' });
  const parsed = parseImport(JSON.stringify(exported));
  const existing = [
    { ...places[0], notes: 'versión local más nueva', updatedAt: '2026-12-08T00:00:00.000Z', tags: [] },
    { ...places[1], notes: 'versión local vieja', updatedAt: '2026-12-01T00:00:00.000Z', tags: [] },
  ];
  const { placesToPut, tagsToPut, stats } = mergeImport({ existingPlaces: existing, existingTags: FIXED_TAGS, incoming: parsed });
  assert.deepEqual(stats, { added: 0, updated: 1, unchanged: 1, visits: 0, removed: 0 });
  assert.equal(placesToPut.length, 1);
  assert.equal(placesToPut[0].id, 'p1');
  assert.equal(tagsToPut.length, 0, 'p2 no se actualizó, así que no hace falta crear Revisita');

  const fresh = mergeImport({ existingPlaces: [], existingTags: FIXED_TAGS, incoming: parsed });
  assert.equal(fresh.tagsToPut.length, 1);
  assert.equal(fresh.tagsToPut[0].name, 'Revisita');
  assert.equal(fresh.tagsToPut[0].color, '#1565c0');
});

test('un archivo de la versión anterior con "No visitar" usa la etiqueta fija "No atiende"', () => {
  const oldTags = [...FIXED_TAGS, { id: 'no-visitar', name: 'No visitar', color: '#c62828', fixed: true }];
  const oldById = new Map(oldTags.map((t) => [t.id, t]));
  const old = [{ ...places[1], id: 'v1', tags: ['no-visitar'] }];
  const parsed = parseImport(JSON.stringify(buildExport({ places: old, tagsById: oldById, exportedBy: 'Ana' })));
  assert.deepEqual(parsed.places[0].tags, ['No visitar']);
  const { placesToPut, tagsToPut } = mergeImport({ existingPlaces: [], existingTags: FIXED_TAGS, incoming: parsed });
  assert.equal(tagsToPut.length, 0, 'no crea una etiqueta suelta "No visitar"');
  assert.deepEqual(placesToPut[0].tags, ['no-atiende']);
});

test('al abrir, se quita la etiqueta fija vieja y los lugares pasan a "No atiende"', () => {
  const stored = [...FIXED_TAGS, { id: 'no-visitar', name: 'No visitar', color: '#c62828', fixed: true }];
  const list = [
    { id: 'a', tags: ['no-visitar', 'no-en-casa'] },
    { id: 'b', tags: ['no-en-casa'] },
    { id: 'c', tags: ['no-visitar', 'no-atiende'] },
  ];
  const { tagIdsToRemove, placesToPut } = migrateRenamedTags(stored, list);
  assert.deepEqual(tagIdsToRemove, ['no-visitar']);
  assert.deepEqual(placesToPut, [
    { id: 'a', tags: ['no-atiende', 'no-en-casa'] },
    { id: 'c', tags: ['no-atiende'] },
  ]);
  assert.deepEqual(migrateRenamedTags(FIXED_TAGS, [list[1]]), { tagIdsToRemove: [], placesToPut: [] });
  assert.equal(FIXED_TAGS.find((t) => t.id === 'no-atiende').name, 'No atiende');
});

test('importar avisa que el archivo es de la app de los territorios nuevos', () => {
  const deLaOtraApp = JSON.stringify({ app: 'territorio-nuevo', version: 3, tags: [], places: [] });
  assert.throws(() => parseImport(deLaOtraApp), /Territorio Nuevo/);
  // El aviso tiene que ser el propio, no el genérico de "no es de la app".
  assert.throws(() => parseImport(deLaOtraApp), /Ábrelo en esa app/);
});

test('el nombre del archivo lleva quién informa y oldTerr', () => {
  const fecha = new Date(2026, 11, 20);
  assert.equal(
    nombreArchivoTerritorio({ territory: '7', sharedBy: 'Néstor Rodríguez', now: fecha }),
    'territorio-7-2026-12-20-Nestor-Rodriguez-oldTerr.txt',
  );
  // Sin nombre del publicador no queda un guion suelto.
  assert.equal(
    nombreArchivoTerritorio({ territory: '7', sharedBy: '', now: fecha }),
    'territorio-7-2026-12-20-oldTerr.txt',
  );
  // Un nombre con signos raros no rompe el archivo.
  assert.equal(
    nombreArchivoTerritorio({ territory: '12 bis', sharedBy: 'Ana/María *', now: fecha }),
    'territorio-12-bis-2026-12-20-Ana-Maria-oldTerr.txt',
  );
  assert.equal(paraNombreArchivo('  ñandú  '), 'nandu');
  assert.equal(paraNombreArchivo('a'.repeat(60)).length, 30);
});

test('el respaldo y el CSV también llevan quién informa y oldTerr', () => {
  const fecha = new Date(2026, 11, 20);
  assert.equal(
    nombreArchivo('respaldo-ubicaciones', { sharedBy: 'Néstor', now: fecha }),
    'respaldo-ubicaciones-2026-12-20-Nestor-oldTerr.txt',
  );
  assert.equal(
    nombreArchivo('ubicaciones', { sharedBy: 'Néstor', ext: 'csv', now: fecha }),
    'ubicaciones-2026-12-20-Nestor-oldTerr.csv',
  );
  assert.equal(
    nombreArchivo('respaldo-ubicaciones', { now: fecha }),
    'respaldo-ubicaciones-2026-12-20-oldTerr.txt',
  );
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

test('el color del punto prioriza "No atiende"', () => {
  const p = { tags: ['no-en-casa', 'c1', 'no-atiende'] };
  assert.equal(primaryTag(p, tagsById).id, 'no-atiende');
  assert.equal(primaryTag({ tags: ['c1'] }, tagsById).id, 'c1');
  assert.equal(primaryTag({ tags: [] }, tagsById), null);
});

// Separa un CSV simple respetando comillas (solo para las pruebas).
function parseCsv(text, sep) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\r') { /* fin de línea \r\n */ }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  return rows;
}

test('separadores del CSV según el idioma', () => {
  assert.deepEqual(csvSettings('es-ES'), { decimal: ',', sep: ';' });
  assert.deepEqual(csvSettings('es-PY'), { decimal: ',', sep: ';' });
  assert.deepEqual(csvSettings('en-US'), { decimal: '.', sep: ',' });
  assert.deepEqual(csvSettings('es-MX'), { decimal: '.', sep: ',' });
});

test('el CSV tiene una fila por lugar y una columna Sí/No por etiqueta', () => {
  const tricky = {
    id: 'p3', territory: '3', lat: -25.1, lng: -57.2, accuracy: 4.4, manual: false,
    address: 'Calle "A"; casa 2', notes: '=SUMA(1)\nsegunda línea', tags: ['no-atiende'],
    createdBy: 'Luis', createdAt: '2026-12-05T12:00:00.000Z', updatedAt: '2026-12-05T12:00:00.000Z',
  };
  const csv = buildCsv({ places: [...places, tricky], tags, tagsById, decimal: ',', sep: ';' });
  assert.ok(csv.startsWith('\uFEFF'), 'lleva BOM para que Excel lea los acentos');
  const rows = parseCsv(csv.slice(1), ';');
  const [header, ...data] = rows;
  assert.deepEqual(header.slice(0, 6), ['Territorio', 'Etiquetas', 'No en casa', 'No atiende', 'Quiere estudio', 'Revisita']);
  assert.equal(data.length, 3);
  assert.ok(data.every((r) => r.length === header.length), 'todas las filas tienen las mismas columnas');

  const col = (r, name) => r[header.indexOf(name)];
  // Orden: territorio 3 primero, luego el 12 por fecha
  assert.deepEqual(data.map((r) => col(r, 'ID')), ['p3', 'p1', 'p2']);
  const p2 = data[2];
  assert.equal(col(p2, 'Etiquetas'), 'Quiere estudio, Revisita');
  assert.equal(col(p2, 'Quiere estudio'), 'Sí');
  assert.equal(col(p2, 'Revisita'), 'Sí');
  assert.equal(col(p2, 'No en casa'), 'No');
  assert.equal(col(p2, 'Latitud'), '-25,300000');
  assert.equal(col(p2, 'Precisión (m)'), '8');
  assert.equal(col(p2, 'Google Maps'), mapsUrl(-25.3, -57.6));

  const p3 = data[0];
  assert.equal(col(p3, 'Dirección'), 'Calle "A"; casa 2', 'comillas y ; quedan dentro de la celda');
  assert.equal(col(p3, 'Observaciones'), "'=SUMA(1)\nsegunda línea", 'no se interpreta como fórmula');
  assert.equal(col(p3, 'Ajustada a mano'), 'No');
});

test('el CSV tiene el estado y el historial de visitas, y no lleva las bajas', () => {
  const p1 = {
    ...places[1],
    visits: [
      { id: 'p1#inicio', at: '2026-12-07T10:00:00.000Z', by: 'Ana', result: 'no-en-casa', notes: '' },
      { id: 'v1', at: '2026-12-09T15:00:00.000Z', by: 'Luis', result: 'atendio', notes: 'La hija' },
    ],
  };
  const baja = { ...places[0], id: 'p9', eliminado: true };
  const csv = buildCsv({ places: [p1, baja], tags, tagsById, decimal: '.', sep: ',' });
  const [header, ...data] = parseCsv(csv.slice(1), ',');
  assert.equal(data.length, 1);
  const col = (name) => data[0][header.indexOf(name)];
  assert.equal(col('Estado'), 'Atendió');
  assert.equal(col('Visitas'), '2');
  assert.match(col('Historial'), /Ana: No en casa \(registro\) \| .*Luis: Atendió \(La hija\)$/);
});

test('el cierre de ronda viaja en el archivo y se ve en el CSV', () => {
  const p1 = {
    ...places[1],
    tags: [],
    visits: [
      { id: 'p1#inicio', at: '2026-12-07T10:00:00.000Z', by: 'Ana', result: 'no-en-casa', notes: '' },
      { id: 'p1#ronda#2026-12-20T10:00:00.000Z', at: '2026-12-20T10:00:00.000Z', by: 'Encargado', result: 'ronda-cerrada', notes: '' },
    ],
  };
  const parsed = parseImport(JSON.stringify(buildExport({ places: [p1], tagsById, exportedBy: 'Encargado' })));
  assert.equal(parsed.places[0].visits[1].result, 'ronda-cerrada');
  // Ana todavía tiene la casa pendiente: al importar, deja de estarlo.
  const r = mergeImport({ existingPlaces: [places[1]], existingTags: tags, incoming: parsed });
  assert.deepEqual(r.stats, { added: 0, updated: 1, unchanged: 0, visits: 1, removed: 0 });
  assert.deepEqual(r.placesToPut[0].tags, ['borrada'], 'deja de ser "No en casa"');
  const csv = buildCsv({ places: [p1], tags, tagsById, decimal: '.', sep: ',' });
  const [header, row] = parseCsv(csv.slice(1), ',');
  assert.equal(row[header.indexOf('Estado')], 'Ronda cerrada');
  assert.match(row[header.indexOf('Historial')], /Encargado: Ronda cerrada$/);
});
