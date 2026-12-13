// Sección "Territorios" y barra inferior para cambiar entre "No en casa" y "Territorios".
import {
  TERRITORIOS, CEDIDOS, MAPA_GENERAL, TARJETAS_CACHE,
  territorio, titulo, numeroCorto, tarjetaUrl, todasLasTarjetas,
} from './territorios-data.js';

const $ = (sel) => document.querySelector(sel);
const SECCIONES = ['no-en-casa', 'territorios'];

/* ---------- Secciones (barra inferior) ---------- */

let seccion = 'no-en-casa';
let alCambiar = () => {};

export function seccionActual() {
  return seccion;
}

function seccionInicial() {
  // Un archivo recibido desde WhatsApp se importa en "No en casa".
  if (new URLSearchParams(location.search).has('compartido')) return 'no-en-casa';
  const desdeEnlace = location.hash.slice(1);
  if (SECCIONES.includes(desdeEnlace)) return desdeEnlace;
  const guardada = localStorage.getItem('seccion');
  return SECCIONES.includes(guardada) ? guardada : 'no-en-casa';
}

export function mostrarSeccion(nueva) {
  if (!SECCIONES.includes(nueva)) return;
  const cambio = nueva !== seccion;
  seccion = nueva;
  for (const s of SECCIONES) $(`#sec-${s}`).hidden = s !== nueva;
  for (const b of document.querySelectorAll('.tabbar-item')) {
    b.setAttribute('aria-selected', String(b.dataset.section === nueva));
  }
  document.body.dataset.section = nueva;
  localStorage.setItem('seccion', nueva);
  if (location.hash !== `#${nueva}`) {
    history.replaceState(history.state, '', `${location.pathname}${location.search}#${nueva}`);
  }
  if (nueva === 'territorios') renderEstadoSinInternet();
  if (cambio) alCambiar(nueva);
}

/* ---------- Grilla de territorios ---------- */

function renderGrilla() {
  $('#terrResumen').textContent = `${TERRITORIOS.length} territorios · ${CEDIDOS.length} cedidos`;
  $('#terrGrid').innerHTML = TERRITORIOS.map((t) => `
    <button class="terr-btn${t.cedido ? ' cedido' : ''}" type="button" data-terr="${t.n}"
      aria-label="Territorio ${t.n}${t.cedido ? ', cedido' : ''}">
      <span class="terr-num">${numeroCorto(t.n)}</span>
      ${t.cedido ? '<span class="terr-flag">Cedido</span>' : ''}
    </button>`).join('');
}

/* ---------- Visor de la tarjeta ---------- */

let cargaId = 0;      // evita que una imagen anterior pise a la actual

function abrirTarjeta(n) {
  const t = territorio(n);
  if (!t) return;
  const dlg = $('#terrDialog');
  $('#terrTitle').textContent = titulo(t.n);
  $('#terrCedido').hidden = !t.cedido;
  dlg.classList.toggle('cedido', t.cedido);
  const maps = $('#terrMapsBtn');
  maps.hidden = !t.maps;
  if (t.maps) maps.href = t.maps;

  if (!dlg.open) {
    dlg.showModal();
    // El botón "atrás" del celular cierra la tarjeta en vez de salir de la app.
    history.pushState({ visor: t.n }, '');
  }
  cargarImagen(t.n);
}

function cargarImagen(n) {
  const img = $('#terrImg');
  const msg = $('#terrMsg');
  const id = ++cargaId;
  zoom.rot = false;
  img.hidden = true;
  img.removeAttribute('src');
  msg.textContent = 'Cargando tarjeta…';
  msg.hidden = false;
  img.onload = () => {
    if (id !== cargaId) return;
    msg.hidden = true;
    img.hidden = false;
    zoom.w = img.naturalWidth;
    zoom.h = img.naturalHeight;
    img.style.width = `${zoom.w}px`;
    img.style.height = `${zoom.h}px`;
    medirZoom();
    ajustar();
  };
  img.onerror = () => {
    if (id !== cargaId) return;
    msg.textContent = navigator.onLine
      ? 'No se pudo cargar la tarjeta. Intenta de nuevo.'
      : 'Sin conexión. Esta tarjeta todavía no está guardada en el celular: ábrela una vez con internet o usa "Descargar todas las tarjetas".';
  };
  img.alt = titulo(n);
  img.src = tarjetaUrl(n);
}

/* ---------- Zoom: pellizcar, arrastrar, doble toque y girar ---------- */

const zoom = { s: 1, x: 0, y: 0, fit: 1, max: 4, w: 0, h: 0, cw: 0, ch: 0, rot: false };

// Medidas de la imagen tal como se ve (girada o no).
const anchoVisto = () => (zoom.rot ? zoom.h : zoom.w);
const altoVisto = () => (zoom.rot ? zoom.w : zoom.h);

function medirZoom() {
  const r = $('#terrZoom').getBoundingClientRect();
  zoom.cw = r.width;
  zoom.ch = r.height;
  if (!zoom.w || !zoom.cw) return;
  zoom.fit = Math.min(zoom.cw / anchoVisto(), zoom.ch / altoVisto());
  zoom.max = Math.max(zoom.fit * 6, 1);
}

function aplicarZoom() {
  const sw = anchoVisto() * zoom.s;
  const sh = altoVisto() * zoom.s;
  zoom.x = sw <= zoom.cw ? (zoom.cw - sw) / 2 : Math.min(0, Math.max(zoom.cw - sw, zoom.x));
  zoom.y = sh <= zoom.ch ? (zoom.ch - sh) / 2 : Math.min(0, Math.max(zoom.ch - sh, zoom.y));
  const giro = zoom.rot ? ` translate(${zoom.h}px, 0) rotate(90deg)` : '';
  $('#terrImg').style.transform = `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})${giro}`;
}

function ajustar() {
  zoom.s = zoom.fit;
  aplicarZoom();
}

function zoomEn(escala, px, py) {
  const s = Math.min(zoom.max, Math.max(zoom.fit, escala));
  const k = s / zoom.s;
  zoom.x = px - (px - zoom.x) * k;
  zoom.y = py - (py - zoom.y) * k;
  zoom.s = s;
  aplicarZoom();
}

function girar() {
  if (!zoom.w) return;
  zoom.rot = !zoom.rot;
  medirZoom();
  ajustar();
}

function enlazarZoom() {
  const box = $('#terrZoom');
  const pts = new Map();
  let antes = null;
  let inicio = null;
  let movio = false;
  let toque = { t: 0, x: 0, y: 0 };

  const gesto = () => {
    const r = box.getBoundingClientRect();
    const p = [...pts.values()];
    if (p.length === 1) return { n: 1, x: p[0].x - r.left, y: p[0].y - r.top };
    if (p.length >= 2) {
      return {
        n: 2,
        x: (p[0].x + p[1].x) / 2 - r.left,
        y: (p[0].y + p[1].y) / 2 - r.top,
        d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1,
      };
    }
    return null;
  };

  box.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || !zoom.w) return;
    box.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) {
      inicio = { x: e.clientX, y: e.clientY };
      movio = false;
    } else {
      movio = true;
    }
    antes = gesto();
  });

  box.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (inicio && Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y) > 8) movio = true;
    const g = gesto();
    if (g && antes && g.n === antes.n) {
      if (g.n === 2) zoomEn(zoom.s * (g.d / antes.d), antes.x, antes.y);
      zoom.x += g.x - antes.x;
      zoom.y += g.y - antes.y;
      aplicarZoom();
    }
    antes = g;
  });

  const soltar = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    antes = gesto();
    if (e.type !== 'pointerup' || pts.size || movio) return;
    // Doble toque: acercar donde se tocó, o volver a ver la tarjeta entera.
    const r = box.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const ahora = Date.now();
    if (ahora - toque.t < 320 && Math.hypot(x - toque.x, y - toque.y) < 40) {
      if (zoom.s > zoom.fit * 1.05) ajustar();
      else zoomEn(zoom.fit * 3, x, y);
      toque.t = 0;
    } else {
      toque = { t: ahora, x, y };
    }
  };
  box.addEventListener('pointerup', soltar);
  box.addEventListener('pointercancel', soltar);

  box.addEventListener('wheel', (e) => {
    if (!zoom.w) return;
    e.preventDefault();
    const r = box.getBoundingClientRect();
    zoomEn(zoom.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  const centro = (k) => zoomEn(zoom.s * k, zoom.cw / 2, zoom.ch / 2);
  $('#terrZoomIn').addEventListener('click', () => centro(1.6));
  $('#terrZoomOut').addEventListener('click', () => centro(1 / 1.6));
  $('#terrRotate').addEventListener('click', girar);

  // Al girar la pantalla o cambiar el tamaño de la ventana.
  new ResizeObserver(() => {
    if (!zoom.w) return;
    const entera = zoom.s <= zoom.fit * 1.01;
    medirZoom();
    if (entera) ajustar();
    else aplicarZoom();
  }).observe(box);
}

/* ---------- Usar sin internet ---------- */

async function contarGuardadas() {
  const cache = await caches.open(TARJETAS_CACHE);
  const urls = todasLasTarjetas();
  const hay = await Promise.all(urls.map((u) => cache.match(u)));
  return { guardadas: hay.filter(Boolean).length, total: urls.length };
}

async function renderEstadoSinInternet() {
  const card = $('#terrOffline');
  if (!('caches' in window)) {
    card.hidden = true;
    return;
  }
  try {
    const { guardadas, total } = await contarGuardadas();
    const btn = $('#terrDownloadBtn');
    if (guardadas === total) {
      $('#terrOfflineText').textContent = `Las ${total} tarjetas están guardadas en este celular. Se ven sin internet.`;
      btn.hidden = true;
    } else {
      $('#terrOfflineText').textContent = `Guardadas en el celular: ${guardadas} de ${total}. Descárgalas para verlas sin internet (unos 4 MB).`;
      btn.hidden = false;
    }
    card.hidden = false;
  } catch {
    card.hidden = true;
  }
}

async function descargarTodas() {
  const btn = $('#terrDownloadBtn');
  const texto = $('#terrOfflineText');
  btn.disabled = true;
  const urls = todasLasTarjetas();
  let listas = 0;
  let fallas = 0;
  try {
    const cache = await caches.open(TARJETAS_CACHE);
    const pendientes = [...urls];
    const trabajar = async () => {
      while (pendientes.length) {
        const u = pendientes.shift();
        try {
          if (!(await cache.match(u))) {
            const res = await fetch(u);
            if (!res.ok) throw new Error(res.status);
            await cache.put(u, res);
          }
          listas++;
        } catch {
          fallas++;
        }
        texto.textContent = `Descargando… ${listas} de ${urls.length}`;
      }
    };
    await Promise.all([trabajar(), trabajar(), trabajar(), trabajar()]);
  } catch {
    fallas = urls.length - listas;
  }
  btn.disabled = false;
  await renderEstadoSinInternet();
  if (fallas) {
    texto.textContent = `No se pudieron descargar ${fallas} tarjetas. Revisa la conexión e intenta de nuevo.`;
  }
}

/* ---------- Inicio ---------- */

export function initSecciones(callback) {
  if (callback) alCambiar = callback;
  renderGrilla();
  enlazarZoom();

  for (const b of document.querySelectorAll('.tabbar-item')) {
    b.addEventListener('click', () => mostrarSeccion(b.dataset.section));
  }
  $('#terrGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-terr]');
    if (btn) abrirTarjeta(btn.dataset.terr);
  });
  $('#mapaGeneralBtn').addEventListener('click', () => abrirTarjeta(MAPA_GENERAL));
  $('#terrDownloadBtn').addEventListener('click', descargarTodas);

  const dlg = $('#terrDialog');
  $('#terrCloseBtn').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) dlg.close();
  });
  dlg.addEventListener('close', () => {
    cargaId++;
    zoom.w = 0;
    $('#terrImg').removeAttribute('src');
    if (history.state?.visor) history.back();
    renderEstadoSinInternet();
  });
  window.addEventListener('popstate', () => {
    if (dlg.open && !history.state?.visor) dlg.close();
  });
  // Si la app se recargó con la tarjeta abierta, quita ese paso del historial.
  if (history.state?.visor) history.replaceState(null, '');

  seccion = seccionInicial();
  mostrarSeccion(seccion);
}
