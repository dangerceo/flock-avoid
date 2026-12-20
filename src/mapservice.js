/**
 * Danger map service config: the ONE place that knows where map data comes from.
 * Nothing else in the app hard-codes a tile, geocoding or routing host.
 *
 * The basemap is regional: Danger's own tile service around the Bay Area, and
 * OpenFreeMap's public keyless OpenStreetMap tiles everywhere else (and whenever
 * the Danger service is unreachable). Widening `region`/`coverage` below is all it
 * takes to hand more of the map to the Danger service as its tiles grow.
 */
import { OFM_DARK_TWEAKS } from './basemap-tweaks.js';

const env = import.meta.env || {};
const OFM_DARK = 'https://tiles.openfreemap.org/styles/dark';
const DANGER_BASE = (env.VITE_DANGER_MAPS_URL || 'https://world.danger.plus/map/v1').replace(/\/$/, '');
// Setting VITE_MAP_STYLE_URL forces one style everywhere and turns regional switching off.
const forcedStyle = env.VITE_MAP_STYLE_URL || null;

export const mapservice = {
  /**
   * Basemaps. `fallback` covers everywhere (public OpenStreetMap tiles from OpenFreeMap).
   * `danger` is our own tile service: used when the view centre is inside `region`
   * and the whole view fits inside `coverage` (where it actually has detailed tiles),
   * and only if its health check answers. Anything else gets the fallback.
   */
  basemaps: {
    fallback: {
      styleUrl: forcedStyle || OFM_DARK,
      tweaks: forcedStyle ? null : OFM_DARK_TWEAKS,
    },
    danger: forcedStyle || env.VITE_DANGER_MAPS === 'off' ? null : {
      styleUrl: `${DANGER_BASE}/styles/dark.json`,
      healthUrl: `${DANGER_BASE}/health`,
      tweaks: null,
      // San Francisco and the outer Bay Area: [west, south, east, north]
      region: [-123.6, 36.5, -121.0, 38.9],
      // California, where the pilot has street-level tiles
      coverage: [-124.49, 32.45, -114.05, 42.05],
    },
  },
  maxZoom: 19,
  // Added to whatever attribution the style's own sources declare.
  extraAttribution: 'Camera data: <a href="https://deflock.org" target="_blank" rel="noopener">DeFlock</a>',

  geocodeUrl: env.VITE_GEOCODE_URL || 'https://nominatim.openstreetmap.org',
  osrmUrl: env.VITE_OSRM_URL || 'https://router.project-osrm.org/route/v1/driving',
  valhallaUrl: env.VITE_VALHALLA_URL || 'https://valhalla1.openstreetmap.de/route',
  // The public Valhalla server rejects requests with more than 20 exclusion polygons.
  maxExcludePolygons: Number(env.VITE_MAX_EXCLUDE_POLYGONS) || 20,

  cameraRegionUrls: ['https://shimmering-aldrin.pages.dev/api/regions', '/api/regions'],
  // Camera data older than this is flagged in the UI.
  cameraStaleDays: 30,
};
