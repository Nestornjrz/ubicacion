// Ejecutar con: node --test tests/gps.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distanciaM, nuevaSerie, promediar, agregarLectura } from '../js/gps.js';

const BASE = { lat: -25.37, lng: -57.46 };
// Punto a `norte` y `este` metros de BASE.
function punto(norte, este) {
  return {
    lat: BASE.lat + norte / 111195,
    lng: BASE.lng + este / (111195 * Math.cos(BASE.lat * Math.PI / 180)),
  };
}
const lectura = (norte, este, acc, t) => ({ ...punto(norte, este), acc, t });

test('distanciaM mide metros', () => {
  assert.ok(Math.abs(distanciaM(BASE, punto(100, 0)) - 100) < 0.5);
  assert.ok(Math.abs(distanciaM(BASE, punto(30, 40)) - 50) < 0.5);
});

test('las lecturas más precisas pesan más', () => {
  // ±4 m pesa 4 veces más que ±8 m: el punto queda al 20 % del camino hacia la de ±8 m.
  const p = promediar([lectura(0, 0, 4, 0), lectura(10, 0, 8, 1000)]);
  assert.ok(Math.abs(distanciaM(BASE, p) - 2) < 0.1);
});

test('promediar no achica la precisión por debajo de la de las lecturas', () => {
  const iguales = Array.from({ length: 20 }, (_, i) => lectura(0, 0, 5, i * 1000));
  const p = promediar(iguales);
  assert.equal(p.n, 20);
  assert.ok(Math.abs(p.accuracy - 5) < 1e-9);
  assert.ok(distanciaM(BASE, p) < 1e-6);
});

test('si las lecturas se dispersan más que su precisión, se informa la dispersión', () => {
  const p = promediar([lectura(12, 0, 3, 0), lectura(-12, 0, 3, 1000)]);
  assert.ok(distanciaM(BASE, p) < 0.01);
  assert.ok(Math.abs(p.accuracy - 12) < 0.1);
});

test('una lectura suelta lejos del promedio se descarta', () => {
  const s = nuevaSerie();
  assert.equal(agregarLectura(s, lectura(0, 0, 5, 0)), 'nueva');
  assert.equal(agregarLectura(s, lectura(1, 1, 5, 1000)), 'agregada');
  assert.equal(agregarLectura(s, lectura(40, 0, 5, 2000)), 'descartada');
  assert.equal(agregarLectura(s, lectura(-1, 0, 5, 3000)), 'agregada');
  assert.equal(s.lecturas.length, 3);
  assert.ok(distanciaM(BASE, promediar(s.lecturas)) < 2);
});

test('varias lecturas seguidas lejos: el publicador se movió y el promedio empieza de nuevo', () => {
  const s = nuevaSerie();
  for (let i = 0; i < 8; i++) agregarLectura(s, lectura(0, 0, 5, i * 1000));
  assert.equal(agregarLectura(s, lectura(30, 0, 5, 9000)), 'descartada');
  assert.equal(agregarLectura(s, lectura(31, 0, 5, 10000)), 'descartada');
  assert.equal(agregarLectura(s, lectura(30, 1, 5, 11000)), 'nueva');
  assert.equal(s.lecturas.length, 3);
  assert.ok(distanciaM(punto(30, 0), promediar(s.lecturas)) < 2);
});

test('una lectura suelta justo antes de moverse no entra en el promedio del lugar nuevo', () => {
  const s = nuevaSerie();
  for (let i = 0; i < 8; i++) agregarLectura(s, lectura(0, 0, 5, i * 1000));
  assert.equal(agregarLectura(s, lectura(50, 0, 5, 8000)), 'descartada'); // suelta, al norte
  assert.equal(agregarLectura(s, lectura(0, 35, 5, 9000)), 'descartada'); // se movió al este
  assert.equal(agregarLectura(s, lectura(1, 35, 5, 10000)), 'descartada');
  assert.equal(agregarLectura(s, lectura(0, 36, 5, 11000)), 'nueva');
  const p = promediar(s.lecturas);
  assert.equal(p.n, 3);
  assert.ok(distanciaM(punto(0, 35), p) < 2);
  assert.ok(p.accuracy < 6);
});

test('se guardan como mucho 30 lecturas del último minuto', () => {
  const s = nuevaSerie();
  for (let i = 0; i < 45; i++) agregarLectura(s, lectura(0, 0, 5, i * 1000));
  assert.equal(s.lecturas.length, 30);
  // Pasado un minuto sin lecturas, la siguiente empieza una serie nueva.
  assert.equal(agregarLectura(s, lectura(0, 0, 5, 44000 + 61000)), 'nueva');
  assert.equal(s.lecturas.length, 1);
});
