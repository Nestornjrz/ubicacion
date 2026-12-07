// Utilidades de mapa (Leaflet se carga como script global: window.L).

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
