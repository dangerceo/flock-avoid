/**
 * Fetches and caches camera data from the DeFlock CDN.
 */
import { getTilesForBounds } from './utils.js';

const DEFLOCK_CDN = '/api/regions';
const tileCache = new Map();

/**
 * Fetch cameras for all tiles overlapping the given bounds.
 * @param {Object} bounds - { minLat, maxLat, minLon, maxLon }
 * @param {Function} onProgress - callback(loadedCount)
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

        try {
            const url = `${DEFLOCK_CDN}/${tile.lat}/${tile.lon}.json?v=${Date.now()}`;
            const res = await fetch(url);

            if (!res.ok) {
                tileCache.set(key, []);
                loaded++;
                onProgress?.(loaded, tiles.length);
                return;
            }

            const data = await res.json();
            const parsed = Array.isArray(data) ? data : [];
            tileCache.set(key, parsed);
            cameras.push(...parsed);
        } catch (e) {
            console.warn(`Failed to fetch tile ${key}:`, e);
            tileCache.set(key, []);
        }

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
