// Perímetros de los territorios: saber si un punto cae dentro de su territorio.
// Los datos salen de js/perimetros-data.js (generado con tools/actualizar-perimetros.mjs).
import { PERIMETROS, LIMITE } from './perimetros-data.js';

export { PERIMETROS, LIMITE };

// Metros de margen junto al borde: el GPS y el dibujo del mapa pueden fallar por unos metros.
export const TOLERANCIA = 15;

export function perimetro(t) {
  return PERIMETROS[String(t)] || null;
}

// ¿El punto está dentro del polígono? anillo = [[lat, lng], …]
export function dentro(lat, lng, anillo) {
  let adentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [yi, xi] = anillo[i];
    const [yj, xj] = anillo[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) adentro = !adentro;
  }
  return adentro;
}

// Distancia en metros del punto al borde del polígono (aproximación plana, sirve para distancias cortas).
export function distanciaBorde(lat, lng, anillo) {
  const kLat = 111320;
  const kLng = 111320 * Math.cos((lat * Math.PI) / 180);
  let min = Infinity;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const ax = (anillo[j][1] - lng) * kLng;
    const ay = (anillo[j][0] - lat) * kLat;
    const bx = (anillo[i][1] - lng) * kLng;
    const by = (anillo[i][0] - lat) * kLat;
    const dx = bx - ax;
    const dy = by - ay;
    const largo = dx * dx + dy * dy;
    const t = largo ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / largo)) : 0;
    min = Math.min(min, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return min;
}

// Centro del rectángulo que encierra el territorio: [lat, lng], o null si no tiene perímetro.
// Sirve para centrar el enlace de Google Maps.
export function centro(t) {
  const anillo = perimetro(t);
  if (!anillo) return null;
  const lats = anillo.map((p) => p[0]);
  const lngs = anillo.map((p) => p[1]);
  return [(Math.min(...lats) + Math.max(...lats)) / 2, (Math.min(...lngs) + Math.max(...lngs)) / 2];
}

// Número del territorio que contiene el punto, o null si no cae en ninguno.
export function territorioEn(lat, lng) {
  for (const [t, anillo] of Object.entries(PERIMETROS)) {
    if (dentro(lat, lng, anillo)) return t;
  }
  return null;
}

// Lugares marcados en un territorio que en el mapa caen dentro de otro (por ejemplo, porque quien los
// marcó tenía elegido otro número). Devuelve [{ de, a, lugares }], uno por cada par de territorios.
// `disponibles`: los territorios a los que se puede pasar un lugar.
export function enOtroTerritorio(lugares, disponibles) {
  const grupos = new Map();
  for (const p of lugares) {
    const { ok, otro } = revisarPunto(p.territory, p.lat, p.lng);
    if (ok || !otro || !disponibles.includes(otro)) continue;
    const clave = `${p.territory}|${otro}`;
    if (!grupos.has(clave)) grupos.set(clave, { de: p.territory, a: otro, lugares: [] });
    grupos.get(clave).lugares.push(p);
  }
  return [...grupos.values()];
}

// Revisa si un punto que se va a guardar en el territorio t cae dentro de su perímetro.
// Devuelve { ok: true } si está adentro, cerca del borde o si el territorio no tiene perímetro;
// si no, { ok: false, otro } con el territorio donde parece estar (o null).
export function revisarPunto(t, lat, lng) {
  const anillo = perimetro(t);
  if (!anillo || dentro(lat, lng, anillo) || distanciaBorde(lat, lng, anillo) <= TOLERANCIA) return { ok: true };
  return { ok: false, otro: territorioEn(lat, lng) };
}
