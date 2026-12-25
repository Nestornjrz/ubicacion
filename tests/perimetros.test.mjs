// Ejecutar con: node --test tests/perimetros.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PERIMETROS, LIMITE, TOLERANCIA, perimetro, dentro, distanciaBorde, territorioEn, revisarPunto,
  enOtroTerritorio,
} from '../js/perimetros.js';
import { DISPONIBLES } from '../js/territorios-data.js';
import { anillo, leerKml } from '../tools/actualizar-perimetros.mjs';

// Un punto que seguro está dentro del polígono: el centro de un triángulo formado por tres vértices
// vecinos, si cae adentro.
function puntoInterior(pol) {
  for (let i = 0; i < pol.length; i++) {
    const [a, b, c] = [pol[i], pol[(i + 1) % pol.length], pol[(i + 2) % pol.length]];
    const p = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
    if (dentro(p[0], p[1], pol) && distanciaBorde(p[0], p[1], pol) > 1) return p;
  }
  throw new Error('sin punto interior');
}

test('hay perímetro para cada territorio disponible menos el 12, y el límite de la congregación', () => {
  const sin = DISPONIBLES.filter((t) => !perimetro(t));
  assert.deepEqual(sin, ['12']);
  assert.ok(Array.isArray(LIMITE) && LIMITE.length > 10);
  for (const [t, pol] of Object.entries(PERIMETROS)) {
    assert.ok(pol.length >= 3, `territorio ${t}`);
    for (const [lat, lng] of pol) assert.ok(lat > -26 && lat < -25 && lng > -58 && lng < -57, `territorio ${t}`);
  }
});

test('un punto dentro de un territorio se reconoce y no da aviso', () => {
  for (const t of ['1', '14', '27', '40']) {
    const [lat, lng] = puntoInterior(perimetro(t));
    assert.equal(territorioEn(lat, lng), t);
    assert.deepEqual(revisarPunto(t, lat, lng), { ok: true });
  }
});

test('un punto en otro territorio da aviso y dice cuál es', () => {
  const [lat, lng] = puntoInterior(perimetro('14'));
  assert.deepEqual(revisarPunto('1', lat, lng), { ok: false, otro: '14' });
});

test('un punto lejos de todo da aviso sin territorio', () => {
  assert.deepEqual(revisarPunto('1', -25.2, -57.6), { ok: false, otro: null });
});

test('cerca del borde (dentro de la tolerancia) no da aviso', () => {
  const pol = perimetro('1');
  const [a, b] = pol;
  const medio = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  assert.ok(distanciaBorde(medio[0], medio[1], pol) < 0.5);
  // 10 m hacia el norte o el sur del borde: uno de los dos queda afuera, pero dentro del margen.
  const d = 10 / 111320;
  for (const lat of [medio[0] + d, medio[0] - d]) {
    assert.ok(distanciaBorde(lat, medio[1], pol) <= TOLERANCIA);
    assert.equal(revisarPunto('1', lat, medio[1]).ok, true);
  }
});

test('sin perímetro (territorio 12 o uno importado) no da aviso', () => {
  assert.deepEqual(revisarPunto('12', 0, 0), { ok: true });
  assert.deepEqual(revisarPunto('Campaña', 0, 0), { ok: true });
});

test('lectura del KML del mapa general', () => {
  assert.deepEqual(anillo(' -57.1,-25.1,0 -57.2,-25.2,0 -57.3,-25.1,0 -57.1,-25.1,0 '),
    [[-25.1, -57.1], [-25.2, -57.2], [-25.1, -57.3]]);
  const poly = (nombre, coords) => `<Placemark><name>${nombre}</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${coords}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
  const kml = poly('Territorio 3', '1,1,0 2,1,0 2,2,0 1,1,0') +
    '<Placemark><name>7</name><Point><coordinates>1,1,0</coordinates></Point></Placemark>' +
    poly('Límite', '0,0,0 5,0,0 5,5,0 0,5,0 0,0,0');
  const r = leerKml(kml);
  assert.deepEqual(Object.keys(r.perimetros), ['3']);
  assert.equal(r.limite.length, 4);
  assert.throws(() => leerKml(kml + poly('Territorio 3', '1,1,0 2,1,0 2,2,0')), /dos veces/);
});

test('lugares marcados en un territorio que caen dentro de otro', () => {
  const punto = (t) => { const [lat, lng] = puntoInterior(PERIMETROS[t]); return { lat, lng }; };
  // Dos territorios disponibles y separados: el punto de uno queda lejos del otro.
  const con = DISPONIBLES.filter((t) => PERIMETROS[t] && puntoInterior(PERIMETROS[t]) && territorioEn(...Object.values(punto(t))) === t);
  const bien = con[0];
  const otro = con.find((t) => !revisarPunto(bien, ...Object.values(punto(t))).ok);
  const lugares = [
    { id: 'ok', territory: bien, ...punto(bien) },
    { id: 'mal1', territory: bien, ...punto(otro) },
    { id: 'mal2', territory: bien, ...punto(otro) },
    { id: 'lejos', territory: bien, lat: 0, lng: 0 },
  ];
  const r = enOtroTerritorio(lugares, DISPONIBLES);
  assert.deepEqual(r.map((g) => [g.de, g.a, g.lugares.map((p) => p.id)]), [[bien, otro, ['mal1', 'mal2']]]);
  assert.deepEqual(enOtroTerritorio(lugares, DISPONIBLES.filter((t) => t !== otro)), [], 'no se pasa a uno que no está disponible');
});
