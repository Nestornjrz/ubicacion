// Datos de la sección "Territorios": tarjeta S-12-S y mapa de Google My Maps de cada territorio.
// Para marcar o desmarcar un territorio cedido, cambia la lista CEDIDOS y publica.

// Nombre de la caché de las tarjetas. Es el mismo que usa sw.js: si cambias
// las imágenes de la carpeta terr/, sube el número en los dos archivos.
export const TARJETAS_CACHE = 'tarjetas-v1';

export const MAPA_GENERAL = 999;

export const CEDIDOS = [9, 10, 11, 24, 25, 26, 29, 30, 31, 32, 33, 38];

const MAPS = {
  1: 'https://www.google.com/maps/d/u/0/edit?mid=1du8SbLdsGrl2HV15u6b9NM7-VpuGfjA&usp=sharing',
  2: 'https://www.google.com/maps/d/u/0/edit?mid=1aFX_GngUOLcCu016igJ9pmKVNQ66bII&usp=sharing',
  3: 'https://www.google.com/maps/d/u/0/edit?mid=12OA0JcDnJs4IKwgZiN5vA9WNvCKqnRo&usp=sharing',
  4: 'https://www.google.com/maps/d/u/0/edit?mid=14iZ8w4Kr7v0fMF4RJf5U0V6wnDfjVKA&usp=sharing',
  5: 'https://www.google.com/maps/d/u/0/edit?mid=1wbHZWaADQPU9qGKRDLcjKXrPdhx9IpM&usp=sharing',
  6: 'https://www.google.com/maps/d/u/0/edit?mid=1LY7C15NyXSd9T8AF9vZNsW4fGBUjyLE&usp=sharing',
  7: 'https://www.google.com/maps/d/u/0/edit?mid=1B9D8noc0PJ2ELRw3-yhsRZ25Hm8WRZA&usp=sharing',
  8: 'https://www.google.com/maps/d/u/0/edit?mid=12Q_2KnFSFHH0T7LfCGn7cnVT7eEqWCQ&usp=sharing',
  9: 'https://www.google.com/maps/d/u/0/edit?mid=1AAP0E_UUwXvCBW6sPeoZ7shR3ufYoz4&usp=sharing',
  10: 'https://www.google.com/maps/d/u/0/edit?mid=1UDhm1X_WXL51s8zl3-pxk7Z9TFx5mcQ&usp=sharing',
  11: 'https://www.google.com/maps/d/u/0/edit?mid=1cbKO2oLiCXFarX_mzl5lI28rSYQRKJQ&usp=sharing',
  12: 'https://www.google.com/maps/d/u/0/edit?mid=11m2WpPQZTPxvskKFlGbKAx6Sc8ZE7bA&usp=sharing',
  13: 'https://www.google.com/maps/d/u/0/edit?mid=1tT-L4EKCNuxHC7R3cLuMVoqxl8-E43Y&usp=sharing',
  14: 'https://www.google.com/maps/d/u/0/edit?mid=1uL3bfHeaO9LvmgV2N51lojcfIOut8mg&usp=sharing',
  15: 'https://www.google.com/maps/d/u/0/edit?mid=1VohZGa2c-4XrdShbaEVvL7MxyhpgPaw&usp=sharing',
  16: 'https://www.google.com/maps/d/u/0/edit?mid=19Mn-6D5L9dagrl8hnEZXnf3VZhnvxQo&usp=sharing',
  17: 'https://www.google.com/maps/d/viewer?mid=1hFfLH39aLoAXL_8ohnIEsIrRW_9AnZg&ll=-25.373684513091302%2C-57.469724500000005&z=18',
  18: 'https://www.google.com/maps/d/u/0/edit?mid=1rd4p6nwsPGt51-CwXSyISJ5JpiGgczk&usp=sharing',
  19: 'https://www.google.com/maps/d/u/0/edit?mid=17oqaVQQjKxcHp9acBeIy-z5En0zPEZk&usp=sharing',
  20: 'https://www.google.com/maps/d/u/0/edit?mid=1Bs6qY5lVaC4U8ztUO0lfYQCPmSdbDz4&usp=sharing',
  21: 'https://www.google.com/maps/d/u/0/edit?mid=1y-dwqg_zLJ4u1n9Vwd0XpAaJ92T6X1s&usp=sharing',
  22: 'https://www.google.com/maps/d/u/0/edit?mid=1VJJb48bK5AZojCkJp6tulnwRhXAvbSo&usp=sharing',
  23: 'https://www.google.com/maps/d/u/0/edit?mid=13AGOTliGjEBVECJfGlmrJ6CZGk3bi-c&usp=sharing',
  24: 'https://www.google.com/maps/d/u/0/edit?mid=1-HN05NuVs-CKawXq-NxVLvdAb-Ow9cw&usp=sharing',
  25: 'https://www.google.com/maps/d/u/0/edit?mid=1k93A0IZwYJsw1mDzvyctXG5JKlvgX54&usp=sharing',
  26: 'https://www.google.com/maps/d/u/0/edit?mid=12u8KwJhrBHUt11tUFh9T8drdPkbP_nI&usp=sharing',
  27: 'https://www.google.com/maps/d/u/0/edit?mid=1vOTLkXEm361ymyUColxy_5oyg8EiEBI&usp=sharing',
  28: 'https://www.google.com/maps/d/u/0/edit?mid=1fNZGulWg4Lmkob5YFgitZecIZeO2hPk&usp=sharing',
  29: 'https://www.google.com/maps/d/u/0/edit?mid=1L-oVYo5WCUBScc_ijyJNL-fHjnLONg8&usp=sharing',
  30: 'https://www.google.com/maps/d/u/0/edit?mid=1eSU8Cmm8Lhr8Czur95E2giW3wbgkcMI&usp=sharing',
  31: 'https://www.google.com/maps/d/u/0/edit?mid=1eIlXx5ELPCP4gPHbqB-CF-dY-1q5BJg&usp=sharing',
  32: 'https://www.google.com/maps/d/u/0/edit?mid=1TTLuvuzwHP8bhM_Ky2QRfjZxt8bAHeQ&usp=sharing',
  33: 'https://www.google.com/maps/d/u/0/edit?mid=11_eSanGr7SkV7vQx8zAcMBWeT4rgv9M&usp=sharing',
  34: 'https://www.google.com/maps/d/u/0/edit?mid=1OxGigXz-rt__zCglWM_BX93aE45_saQ&usp=sharing',
  35: 'https://www.google.com/maps/d/u/0/edit?mid=1quy1LiJlOMp6AyeJKrToZHCXlFQ6bmc&usp=sharing',
  36: 'https://www.google.com/maps/d/u/0/edit?mid=1yyVtysGmfqhikSZnAGuBoWcCIgXd3rE&usp=sharing',
  37: 'https://www.google.com/maps/d/u/0/edit?mid=1YrRbIml_ECPVhN22QQXNtCKdaaviatk&usp=sharing',
  38: 'https://www.google.com/maps/d/u/0/edit?mid=1gCAfDgpoFccMPK-ZOv0WaxsFwbjIe0Q&usp=sharing',
  39: 'https://www.google.com/maps/d/u/0/edit?mid=1ZKooEuNtkcq9kEtOr5z4I4UaWDkygQk&usp=sharing',
  40: 'https://www.google.com/maps/d/u/0/edit?mid=1K1GUHWjxAJyNJs7KaNKUTMXyF1FXjTc&usp=sharing',
  [MAPA_GENERAL]: 'https://www.google.com/maps/d/viewer?mid=1MOcsUQX6JNhIedO3zdRuw-kx61_1o14&ll=-25.373632759338665%2C-57.46741937165834&z=15',
};

export const TERRITORIOS = Array.from({ length: 40 }, (_, i) => i + 1).map((n) => ({
  n,
  cedido: CEDIDOS.includes(n),
  maps: MAPS[n],
}));

// Territorios que se pueden elegir en "No en casa" para guardar ubicaciones (los no cedidos),
// como texto: así se guardan en cada ubicación.
export const DISPONIBLES = TERRITORIOS.filter((t) => !t.cedido).map((t) => String(t.n));

const GENERAL ={ n: MAPA_GENERAL, cedido: false, maps: MAPS[MAPA_GENERAL] };

export function territorio(n) {
  const num = Number(n);
  if (num === MAPA_GENERAL) return GENERAL;
  return TERRITORIOS.find((t) => t.n === num) || null;
}

export function titulo(n) {
  return Number(n) === MAPA_GENERAL ? 'Mapa general' : `Territorio ${n}`;
}

// Como en las tarjetas: 01, 02… 40.
export function numeroCorto(n) {
  return String(n).padStart(2, '0');
}

export function tarjetaUrl(n) {
  return `terr/terr-${n}.webp`;
}

export function todasLasTarjetas() {
  return [...TERRITORIOS.map((t) => tarjetaUrl(t.n)), tarjetaUrl(MAPA_GENERAL)];
}
