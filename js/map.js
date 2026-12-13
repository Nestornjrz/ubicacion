// Utilidades de mapa (Leaflet se carga como script global: window.L).

import { PERIMETROS, LIMITE } from './perimetros.js';

const L = window.L;

export function tileLayer() {
  return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    // Pedimos las imágenes con CORS para que el service worker pueda guardarlas
    // y el mapa de las zonas ya vistas funcione sin internet.
    crossOrigin: true,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
  });
}

export function pinIcon(color = '#1f5f8b') {
  return L.divIcon({
    className: 'pin-icon',
    html: `<span style="--pin:${color}"></span>`,
    iconSize: [30, 40],
    iconAnchor: [15, 38],
  });
}

export function placeMarker(lat, lng, color) {
  return L.circleMarker([lat, lng], {
    radius: 10,
    color: '#ffffff',
    weight: 2.5,
    fillColor: color,
    fillOpacity: 0.95,
  });
}

// Botón "mi ubicación" dentro del mapa.
export function locateControl(onClick) {
  const Control = L.Control.extend({
    options: { position: 'topright' },
    onAdd() {
      const btn = L.DomUtil.create('button', 'map-btn');
      btn.type = 'button';
      btn.title = 'Mi ubicación';
      btn.setAttribute('aria-label', 'Mi ubicación');
      btn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="4" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
      L.DomEvent.disableClickPropagation(btn);
      L.DomEvent.on(btn, 'click', (e) => {
        L.DomEvent.preventDefault(e);
        onClick();
      });
      return btn;
    },
  });
  return new Control();
}

// Perímetros de los territorios: el actual resaltado y los demás en gris, con su número.
// Van en un panel propio, debajo de los puntos, y no reciben toques (así se puede marcar
// el punto en el mapa del formulario).
const ZOOM_ETIQUETAS = 14;

export function perimetrosLayer(map, actual) {
  if (!map.getPane('perimetros')) {
    map.createPane('perimetros').style.zIndex = 350;
    const etiquetas = () => map.getContainer().classList.toggle('sin-etiquetas', map.getZoom() < ZOOM_ETIQUETAS);
    map.on('zoomend', etiquetas);
    etiquetas();
  }
  const base = { pane: 'perimetros', interactive: false };
  const capa = L.layerGroup();
  if (LIMITE) {
    L.polygon(LIMITE, { ...base, color: '#5f6b76', weight: 2, opacity: 0.8, dashArray: '6 6', fill: false }).addTo(capa);
  }
  const etiqueta = (pol, t, clase) => pol.bindTooltip(String(t), {
    permanent: true, direction: 'center', pane: 'perimetros', className: `terr-label${clase}`,
  });
  for (const [t, anillo] of Object.entries(PERIMETROS)) {
    if (t === String(actual)) continue;
    etiqueta(L.polygon(anillo, { ...base, color: '#5f6b76', weight: 1.5, opacity: 0.7, fill: false }), t, '').addTo(capa);
  }
  const propio = PERIMETROS[String(actual)];
  if (propio) {
    etiqueta(L.polygon(propio, {
      ...base, color: '#1f5f8b', weight: 3.5, opacity: 0.95, fillColor: '#1f5f8b', fillOpacity: 0.07,
    }), actual, ' actual').addTo(capa);
  }
  return capa.addTo(map);
}

export function perimetroBounds(t) {
  const anillo = PERIMETROS[String(t)];
  return anillo ? L.latLngBounds(anillo) : null;
}
