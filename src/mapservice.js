/**
 * Danger map service config: the ONE place that knows where map data comes from.
 * Nothing else in the app hard-codes a tile, geocoding or routing host.
 *
 * Today the basemap is OpenFreeMap's public keyless instance (OpenStreetMap data,
 * OpenMapTiles schema). When the self-hosted Danger map service exists, point
 * VITE_MAP_STYLE_URL (or the default below) at its style and nothing else changes.
 */
import { OFM_DARK_TWEAKS } from './basemap-tweaks.js';

const env = import.meta.env || {};
const OFM_DARK = 'https://tiles.openfreemap.org/styles/dark';
const styleUrl = env.VITE_MAP_STYLE_URL || OFM_DARK;

export const mapservice = {
  styleUrl,
  // Paint overrides applied on top of the style; only the stock OpenFreeMap dark style needs them.
  styleTweaks: styleUrl === OFM_DARK ? OFM_DARK_TWEAKS : null,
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
