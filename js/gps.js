// Promedio de las lecturas del GPS mientras el publicador espera quieto en el lugar.
//
// Cada lectura pesa según su precisión (1 / precisión²): las más precisas cuentan mucho más.
// El promedio deja el punto más estable que una lectura sola, pero la precisión que se informa
// no se achica por promediar: las lecturas tomadas con segundos de diferencia comparten casi todo
// su error (rebotes de la señal en las casas, la atmósfera). Se informa el promedio de sus
// precisiones o, si es mayor, cuánto se dispersan las lecturas alrededor del punto.

export const OBJETIVO_LECTURAS = 10; // a partir de aquí el promedio se da por bueno
const MAX_LECTURAS = 30;
const VENTANA_MS = 60000;
const LEJANAS_PARA_MOVERSE = 3;

// Distancia en metros entre dos puntos cercanos ({ lat, lng }).
export function distanciaM(a, b) {
  const rad = Math.PI / 180;
  const x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6371000;
}

export function nuevaSerie() {
  return { lecturas: [], lejanas: [] };
}

// Lecturas: [{ lat, lng, acc, t }]. Devuelve { lat, lng, accuracy, n }.
export function promediar(lecturas) {
  let suma = 0;
  let lat = 0;
  let lng = 0;
  let acc = 0;
  for (const l of lecturas) {
    const w = 1 / (l.acc * l.acc);
    suma += w;
    lat += w * l.lat;
    lng += w * l.lng;
    acc += w * l.acc;
  }
  const punto = { lat: lat / suma, lng: lng / suma };
  let dispersion = 0;
  for (const l of lecturas) dispersion += (1 / (l.acc * l.acc)) * distanciaM(punto, l) ** 2;
  return {
    ...punto,
    accuracy: Math.max(acc / suma, Math.sqrt(dispersion / suma)),
    n: lecturas.length,
  };
}

function lejos(lecturas, lectura) {
  const p = promediar(lecturas);
  return distanciaM(p, lectura) > Math.max(lectura.acc, p.accuracy);
}

// Suma una lectura a la serie. Devuelve:
// - 'nueva': la serie empezó de cero (primera lectura, o el publicador se movió de lugar);
// - 'agregada': se sumó al promedio;
// - 'descartada': quedó lejos del promedio. Si llegan varias seguidas lejos y juntas entre sí,
//   es que se movió; una suelta que no coincide con las demás no cuenta.
export function agregarLectura(serie, lectura) {
  serie.lecturas = serie.lecturas.filter((l) => lectura.t - l.t <= VENTANA_MS);
  if (!serie.lecturas.length) {
    serie.lecturas = [lectura];
    serie.lejanas = [];
    return 'nueva';
  }
  if (lejos(serie.lecturas, lectura)) {
    if (serie.lejanas.length && lejos(serie.lejanas, lectura)) serie.lejanas = [];
    serie.lejanas.push(lectura);
    if (serie.lejanas.length < LEJANAS_PARA_MOVERSE) return 'descartada';
    serie.lecturas = serie.lejanas;
    serie.lejanas = [];
    return 'nueva';
  }
  serie.lejanas = [];
  serie.lecturas.push(lectura);
  if (serie.lecturas.length > MAX_LECTURAS) serie.lecturas.shift();
  return 'agregada';
}
