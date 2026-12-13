// Ejecutar con: node --test tests/territorios.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  TERRITORIOS, CEDIDOS, DISPONIBLES, MAPA_GENERAL, TARJETAS_CACHE,
  territorio, titulo, numeroCorto, tarjetaUrl, todasLasTarjetas,
} from '../js/territorios-data.js';

const raiz = new URL('../', import.meta.url);

test('hay 40 territorios numerados del 1 al 40', () => {
  assert.equal(TERRITORIOS.length, 40);
  assert.deepEqual(TERRITORIOS.map((t) => t.n), Array.from({ length: 40 }, (_, i) => i + 1));
});

test('los cedidos son los mismos de la app anterior', () => {
  const cedidos = TERRITORIOS.filter((t) => t.cedido).map((t) => t.n);
  assert.deepEqual(cedidos, [9, 10, 11, 24, 25, 26, 29, 30, 31, 32, 33, 38]);
  assert.equal(cedidos.length, CEDIDOS.length);
});

test('para guardar ubicaciones se eligen solo los no cedidos, como texto', () => {
  assert.equal(DISPONIBLES.length, 28);
  for (const c of CEDIDOS) assert.ok(!DISPONIBLES.includes(String(c)), `cedido ${c}`);
  assert.deepEqual(DISPONIBLES.slice(0, 9), ['1', '2', '3', '4', '5', '6', '7', '8', '12']);
});

test('cada territorio y el mapa general tienen un enlace de Google My Maps distinto', () => {
  const todos = [...TERRITORIOS, territorio(MAPA_GENERAL)];
  for (const t of todos) assert.match(t.maps, /^https:\/\/www\.google\.com\/maps\/d\/.+mid=/, `territorio ${t.n}`);
  assert.equal(new Set(todos.map((t) => t.maps)).size, todos.length);
});

test('cada tarjeta existe en la carpeta terr/', () => {
  const urls = todasLasTarjetas();
  assert.equal(urls.length, 41);
  for (const u of urls) assert.ok(existsSync(new URL(u, raiz)), u);
});

test('títulos, números y búsqueda', () => {
  assert.equal(titulo(7), 'Territorio 7');
  assert.equal(titulo(MAPA_GENERAL), 'Mapa general');
  assert.equal(numeroCorto(3), '03');
  assert.equal(numeroCorto(40), '40');
  assert.equal(tarjetaUrl(12), 'terr/terr-12.webp');
  assert.equal(territorio('5').n, 5);
  assert.equal(territorio(41), null);
});

test('el service worker usa la misma caché de tarjetas y guarda los archivos nuevos', () => {
  const sw = readFileSync(new URL('sw.js', raiz), 'utf8');
  assert.ok(sw.includes(`const TARJETAS_CACHE = '${TARJETAS_CACHE}';`));
  assert.ok(sw.includes("'./js/territorios.js'"));
  assert.ok(sw.includes("'./js/territorios-data.js'"));
});
