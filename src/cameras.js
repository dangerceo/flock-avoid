/**
 * Fetches and caches camera data from the DeFlock CDN (via CORS-enabled proxy).
 *
 * A region that fails to load is an ERROR, never "no cameras": telling someone a
 * route is camera-free because the feed was down is the worst thing this app can do.
 */
import { getTilesForBounds } from './utils.js';
import { mapservice } from './mapservice.js';
import { politeFetch } from './net.js';

const tileCache = new Map(); // key -> { cameras, updated: Date|null, missing: boolean }

export class CameraDataError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CameraDataError';
  }
}

async function fetchTile(lat, lon) {
  let lastProblem = 'no endpoint configured';
  for (const base of mapservice.cameraRegionUrls) {
    try {
      const res = await politeFetch(`${base}/${lat}/${lon}.json`, {}, { timeoutMs: 45000, minGapMs: 0 });
      // The feed has no file for regions without cameras (open ocean) and answers 403/404.
      if (res.status === 403 || res.status === 404) {
        return { cameras: [], updated: null, missing: true };
      }
      if (!res.ok) {
        lastProblem = `HTTP ${res.status}`;
        continue;
      }
      const data = await res.json();
      if (!Array.isArray(data)) {
        lastProblem = 'unexpected response';
        continue;
      }
      const modified = Date.parse(res.headers.get('Last-Modified') || '');
      return { cameras: data, updated: Number.isFinite(modified) ? new Date(modified) : null, missing: false };
    } catch (err) {
      lastProblem = err?.message || String(err);
    }
  }
  throw new CameraDataError(`Camera data could not be loaded (${lastProblem}).`);
}

/**
 * Fetch cameras for all tiles overlapping the given bounds.
 * Throws CameraDataError if any needed region cannot be loaded.
 * @param {Object} bounds - { minLat, maxLat, minLon, maxLon }
 * @param {Function} onProgress - callback(loadedCount, totalCount)
 * @returns {Promise<{cameras: Array, dataDate: Date|null, stale: boolean}>}
 *   cameras: { id, lat, lon, tags }; dataDate: oldest update time among the regions used.
 */
export async function fetchCamerasForBounds(bounds, onProgress) {
  const tiles = getTilesForBounds(bounds);
  let loaded = 0;

  const results = await Promise.all(
    tiles.map(async (tile) => {
      const key = `${tile.lat}/${tile.lon}`;
      let entry = tileCache.get(key);
      if (!entry) {
        entry = await fetchTile(tile.lat, tile.lon); // failures are not cached
        tileCache.set(key, entry);
      }
      loaded++;
      onProgress?.(loaded, tiles.length);
      return entry;
    })
  );

  if (results.length > 0 && results.every((r) => r.missing)) {
    throw new CameraDataError('No camera data is published for this area, so it cannot be checked.');
  }

  const dates = results.map((r) => r.updated).filter(Boolean);
  const dataDate = dates.length ? new Date(Math.min(...dates.map((d) => d.getTime()))) : null;
  const stale = dataDate ? Date.now() - dataDate.getTime() > mapservice.cameraStaleDays * 86400000 : false;

  // Filter to only cameras within the actual bounds
  const cameras = results
    .flatMap((r) => r.cameras)
    .filter(
      (c) =>
        c.lat >= bounds.minLat &&
        c.lat <= bounds.maxLat &&
        c.lon >= bounds.minLon &&
        c.lon <= bounds.maxLon
    );

  return { cameras, dataDate, stale };
}

/**
 * Get total cached camera count.
 */
export function getCachedCameraCount() {
  let count = 0;
  for (const entry of tileCache.values()) {
    count += entry.cameras.length;
  }
  return count;
}
