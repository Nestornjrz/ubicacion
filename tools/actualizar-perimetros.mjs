// Descarga el mapa general de Google My Maps y guarda los perímetros en js/perimetros-data.js.
// Ejecutar con: node tools/actualizar-perimetros.mjs
// Después: revisa el resultado, corre las pruebas, sube VERSION en sw.js y publica.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { territorio, MAPA_GENERAL } from '../js/territorios-data.js';

const salida = new URL('../js/perimetros-data.js', import.meta.url);

// Coordenadas KML ("lng,lat,alt lng,lat,alt …") a [[lat, lng], …], sin repetir el primer punto al final.
export function anillo(texto) {
  const pts = texto.trim().split(/\s+/).map((c) => {
    const [lng, lat] = c.split(',').map(Number);
    return [Number(lat.toFixed(6)), Number(lng.toFixed(6))];
  });
  const [a, z] = [pts[0], pts[pts.length - 1]];
  if (pts.length > 1 && a[0] === z[0] && a[1] === z[1]) pts.pop();
  return pts;
}

export function leerKml(kml) {
  const perimetros = {};
  const otros = [];
  for (const [, p] of kml.matchAll(/<Placemark>([\s\S]*?)<\/Placemark>/g)) {
    if (!p.includes('<Polygon>')) continue;
    const nombre = ((p.match(/<name>([^<]*)<\/name>/) || [])[1] || '').trim();
    const borde = p.match(/<outerBoundaryIs>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/);
    if (!borde) continue;
    const puntos = anillo(borde[1]);
    const num = nombre.match(/^Territorio\s+(\d+)$/i);
    if (num) {
      if (perimetros[num[1]]) throw new Error(`El territorio ${num[1]} está dos veces en el mapa general.`);
      perimetros[num[1]] = puntos;
    } else {
      otros.push({ nombre, puntos });
    }
  }
  // El límite de la congregación es el polígono más grande que no es un territorio.
  otros.sort((a, b) => b.puntos.length - a.puntos.length);
  return { perimetros, limite: otros[0]?.puntos || null };
}

async function main() {
  const mid = new URL(territorio(MAPA_GENERAL).maps).searchParams.get('mid');
  const res = await fetch(`https://www.google.com/maps/d/kml?mid=${mid}&forcekml=1`);
  if (!res.ok) throw new Error(`Google respondió ${res.status}`);
  const { perimetros, limite } = leerKml(await res.text());
  const nums = Object.keys(perimetros).sort((a, b) => a - b);
  const faltan = Array.from({ length: 40 }, (_, i) => String(i + 1)).filter((n) => !perimetros[n]);

  const linea = (pts) => JSON.stringify(pts);
  const texto = [
    '// Perímetros de los territorios, tomados del mapa general de Google My Maps.',
    '// Generado por tools/actualizar-perimetros.mjs: no lo edites a mano, corrige el mapa y vuelve a generarlo.',
    '// Cada punto es [latitud, longitud].',
    '',
    `export const ACTUALIZADO = '${new Date().toISOString().slice(0, 10)}';`,
    '',
    `export const LIMITE = ${limite ? linea(limite) : 'null'};`,
    '',
    'export const PERIMETROS = {',
    ...nums.map((n) => `  ${n}: ${linea(perimetros[n])},`),
    '};',
    '',
  ].join('\n');
  writeFileSync(salida, texto);
  console.log(`Guardados ${nums.length} perímetros${limite ? ' y el límite de la congregación' : ''}.`);
  if (faltan.length) console.log(`Sin perímetro en el mapa general: ${faltan.join(', ')}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`No se pudo actualizar: ${e.message}`);
    process.exit(1);
  });
}
