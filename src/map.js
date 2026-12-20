/**
 * Map rendering with MapLibre GL: keyless vector basemap from mapservice,
 * globe when zoomed out, cameras and routes drawn as GPU layers.
 */
import * as maplibregl from 'maplibre-gl';
// MapLibre 6 is ESM-only and finds its worker relative to its own file, which bundlers move: hand it the URL.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { mapservice } from './mapservice.js';
import { applyTweaks } from './basemap-tweaks.js';

let map = null;
let ready = null;
let markers = [];
const EMPTY = { type: 'FeatureCollection', features: [] };
const toLine = (polyline) => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: polyline.map(([lat, lon]) => [lon, lat]) },
});

/** A small tick pointing north (up); rotated per camera by its compass direction. */
function directionTickImage() {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, size / 2, 0, 4);
  grad.addColorStop(0, 'rgba(252, 165, 165, 1)');
  grad.addColorStop(1, 'rgba(252, 165, 165, 0.15)');
  ctx.strokeStyle = grad;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size / 2, size / 2);
  ctx.lineTo(size / 2, 4);
  ctx.stroke();
  return ctx.getImageData(0, 0, size, size);
}

const lastData = { cameras: EMPTY, 'normal-route': EMPTY, 'safe-route': EMPTY };
let basemap = 'fallback'; // which mapservice.basemaps entry is showing
let dangerUp = false;

const inside = ([w, s, e, n], lon, lat) => lon >= w && lon <= e && lat >= s && lat <= n;

/** Danger tiles when centred on its region with the whole view inside its coverage; else the fallback. */
function wantedBasemap() {
  const danger = mapservice.basemaps.danger;
  if (!danger || !dangerUp) return 'fallback';
  const c = map.getCenter();
  const b = map.getBounds();
  const viewCovered =
    inside(danger.coverage, b.getWest(), b.getSouth()) && inside(danger.coverage, b.getEast(), b.getNorth());
  return inside(danger.region, c.lng, c.lat) && viewCovered ? 'danger' : 'fallback';
}

function switchBasemapIfNeeded() {
  const want = wantedBasemap();
  if (want === basemap) return;
  basemap = want;
  map.setStyle(mapservice.basemaps[want].styleUrl, { diff: false }); // 'style.load' re-adds our layers
}

/** (Re)install everything of ours on top of whichever basemap style just loaded. */
function installOverlays() {
  // Globe when zoomed out; MapLibre blends to a flat map as you zoom in.
  map.setProjection({ type: 'globe' });
  map.setSky({ 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 4, 0.7, 6, 0] });
  applyTweaks(map, mapservice.basemaps[basemap].tweaks);

  if (!map.hasImage('camera-direction')) map.addImage('camera-direction', directionTickImage(), { pixelRatio: 2 });
  for (const id of Object.keys(lastData)) {
    if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: lastData[id] });
  }
  const add = (layer) => { if (!map.getLayer(layer.id)) map.addLayer(layer); };

  add({
    id: 'normal-route', type: 'line', source: 'normal-route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#f87171', 'line-width': 4, 'line-opacity': 0.6, 'line-dasharray': [2.5, 2] },
  });
  add({
    id: 'safe-route', type: 'line', source: 'safe-route',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#34d399', 'line-width': 5, 'line-opacity': 0.85 },
  });
  add({
    id: 'cameras-glow', type: 'circle', source: 'cameras',
    paint: {
      'circle-radius': ['case', ['get', 'avoided'], 12, 9],
      'circle-color': '#f87171', 'circle-opacity': 0.25, 'circle-blur': 0.8,
    },
  });
  add({
    id: 'cameras-direction', type: 'symbol', source: 'cameras', minzoom: 12,
    filter: ['has', 'bearing'],
    layout: {
      'icon-image': 'camera-direction',
      'icon-rotate': ['get', 'bearing'],
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
  });
  add({
    id: 'cameras', type: 'circle', source: 'cameras',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 2, 12, 5],
      'circle-color': '#f87171',
      'circle-stroke-color': ['case', ['get', 'avoided'], '#ffffff', 'rgba(248,113,113,0.6)'],
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 12, 2],
    },
  });
}

export function initMap(containerId) {
  maplibregl.setWorkerUrl(workerUrl);
  map = new maplibregl.Map({
    container: containerId,
    style: mapservice.basemaps.fallback.styleUrl,
    center: [-98.35, 39.5], // Center of US
    zoom: 4,
    minZoom: 1.8,
    maxZoom: mapservice.maxZoom,
    attributionControl: false,
  });
  map.addControl(
    new maplibregl.AttributionControl({ compact: false, customAttribution: mapservice.extraAttribution }),
    'bottom-right'
  );
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  map.addControl(new maplibregl.GlobeControl(), 'bottom-right');

  ready = new Promise((resolve) => map.once('style.load', resolve));
  map.on('style.load', installOverlays);

  // Regional basemap: only ever switch to Danger tiles after its health check answers.
  const danger = mapservice.basemaps.danger;
  if (danger) {
    fetch(danger.healthUrl, { signal: AbortSignal.timeout(4000), cache: 'no-store' })
      .then((r) => r.ok && r.json())
      .then((h) => { dangerUp = !!h?.ok; if (dangerUp) switchBasemapIfNeeded(); })
      .catch(() => { dangerUp = false; });
    map.on('moveend', switchBasemapIfNeeded);
    // If the Danger style or its tiles start failing, drop back to the fallback for this visit.
    map.on('error', (e) => {
      const url = String(e?.error?.url || e?.source?.url || '');
      if (basemap === 'danger' && (e?.error?.status >= 500 || e?.error?.name === 'TypeError') && (!url || url.startsWith(danger.styleUrl.split('/styles/')[0]))) {
        dangerUp = false;
        switchBasemapIfNeeded();
      }
    });
  }

  map.on('click', 'cameras', (e) => {
    const p = e.features[0].properties;
    new maplibregl.Popup({ className: 'camera-popup' })
      .setLngLat(e.features[0].geometry.coordinates)
      .setHTML(`
        <div class="camera-popup-title">${escapeHtml(p.manufacturer)}</div>
        <div class="camera-popup-detail">
          <strong>Operator:</strong> ${escapeHtml(p.operator)}<br>
          <strong>Direction:</strong> ${escapeHtml(p.direction)}<br>
          <strong>ID:</strong> ${escapeHtml(String(p.id))}
        </div>`)
      .addTo(map);
  });
  map.on('mouseenter', 'cameras', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'cameras', () => { map.getCanvas().style.cursor = ''; });

  if (import.meta.env?.DEV) {
    globalThis.__map = map;
    globalThis.__basemap = () => basemap;
  }
  return map;
}

// Remember the data so it survives a basemap switch, and draw it if the source is there.
const setData = (id, data) => {
  lastData[id] = data;
  return ready.then(() => map.getSource(id)?.setData(data));
};

/**
 * Display cameras on the map.
 * @param {Array} cameras - array of { id, lat, lon, tags }
 * @param {Set} avoidedIds - set of camera IDs that the safe route avoids
 */
export function displayCameras(cameras, avoidedIds = new Set()) {
  setData('cameras', {
    type: 'FeatureCollection',
    features: cameras.map((cam) => {
      const d = cam.tags?.direction;
      const bearing = parseFloat(d);
      const properties = {
        id: cam.id,
        avoided: avoidedIds.has(cam.id),
        manufacturer: cam.tags?.manufacturer || 'Unknown',
        operator: cam.tags?.operator || 'Unknown',
        direction: d !== undefined && d !== null && d !== '' ? `${d}°` : 'Unknown',
      };
      if (Number.isFinite(bearing)) properties.bearing = bearing;
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [cam.lon, cam.lat] }, properties };
    }),
  });
}

function endpointDot(coord, color) {
  const el = document.createElement('div');
  el.style.cssText = `width:16px;height:16px;background:${color};border:3px solid ${color}66;border-radius:50%;box-shadow:0 0 12px ${color}66;`;
  markers.push(new maplibregl.Marker({ element: el }).setLngLat([coord[1], coord[0]]).addTo(map));
}

/**
 * Display routes on the map.
 * @param {Object|null} normalRoute
 * @param {Object} safeRoute
 */
export function displayRoutes(normalRoute, safeRoute) {
  markers.forEach((m) => m.remove());
  markers = [];
  setData('normal-route', normalRoute ? toLine(normalRoute.polyline) : EMPTY);
  setData('safe-route', toLine(safeRoute.polyline));
  endpointDot(safeRoute.polyline[0], '#22d3ee');
  endpointDot(safeRoute.polyline[safeRoute.polyline.length - 1], '#fb923c');

  const bounds = new maplibregl.LngLatBounds();
  for (const [lat, lon] of [...(normalRoute ? normalRoute.polyline : []), ...safeRoute.polyline]) {
    bounds.extend([lon, lat]);
  }
  map.fitBounds(bounds, { padding: 80, duration: 1200 });
}

/** Clear all route, camera and marker layers. */
export function clearMap() {
  if (!ready) return;
  markers.forEach((m) => m.remove());
  markers = [];
  for (const id of ['cameras', 'normal-route', 'safe-route']) setData(id, EMPTY);
}

export function getMap() {
  return map;
}

/** Call cb({ lat, lon }) when the map (not a camera dot) is clicked. */
export function onMapClick(cb) {
  map.on('click', (e) => {
    if (map.getLayer('cameras') && map.queryRenderedFeatures(e.point, { layers: ['cameras'] }).length) return;
    cb({ lat: e.lngLat.lat, lon: e.lngLat.lng });
  });
}

/** Current view as { minLat, maxLat, minLon, maxLon }. */
export function getViewBounds() {
  const b = map.getBounds();
  return { minLat: b.getSouth(), maxLat: b.getNorth(), minLon: b.getWest(), maxLon: b.getEast() };
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
