/**
 * Fetches and caches camera data from the DeFlock CDN (via CORS-enabled proxy).
 */
import { getTilesForBounds } from './utils.js';

const DEFLOCK_ENDPOINTS = [
  'https://shimmering-aldrin.pages.dev/api/regions',
  '/api/regions',
];
const tileCache = new Map();

async function fetchTileJson(lat, lon) {
  let lastErr = null;
  for (const base of DEFLOCK_ENDPOINTS) {
    try {
      const url = `${base}/${lat}/${lon}.json`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        return Array.isArray(data) ? data : [];
      }
    } catch (err) {
      lastErr = err;
    }
  }
  if (lastErr) {
    console.warn(`Failed to fetch tile ${lat}/${lon}:`, lastErr);
  }
  return [];
}

/**
 * Fetch cameras for all tiles overlapping the given bounds.
 * @param {Object} bounds - { minLat, maxLat, minLon, maxLon }
 * @param {Function} onProgress - callback(loadedCount, totalCount)
 * @returns {Array} array of camera objects { id, lat, lon, tags }
 */
export async function fetchCamerasForBounds(bounds, onProgress) {
  const tiles = getTilesForBounds(bounds);
  const cameras = [];
  let loaded = 0;

  const fetchPromises = tiles.map(async (tile) => {
    const key = `${tile.lat}/${tile.lon}`;

    if (tileCache.has(key)) {
      const cached = tileCache.get(key);
      cameras.push(...cached);
      loaded++;
      onProgress?.(loaded, tiles.length);
      return;
    }

    const parsed = await fetchTileJson(tile.lat, tile.lon);
    tileCache.set(key, parsed);
    cameras.push(...parsed);

    loaded++;
    onProgress?.(loaded, tiles.length);
  });

  await Promise.all(fetchPromises);

  // Filter to only cameras within the actual bounds
  return cameras.filter(
    c =>
      c.lat >= bounds.minLat &&
      c.lat <= bounds.maxLat &&
      c.lon >= bounds.minLon &&
      c.lon <= bounds.maxLon
  );
}

/**
 * Get total cached camera count.
 */
export function getCachedCameraCount() {
  let count = 0;
  for (const cameras of tileCache.values()) {
    count += cameras.length;
  }
  return count;
}
