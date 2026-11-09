/**
 * Geometry and math utilities for camera avoidance routing.
 */

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const EARTH_RADIUS = 6371000; // meters

/**
 * Haversine distance between two lat/lng points.
 * @returns {number} distance in meters
 */
export function haversineDistance(lat1, lon1, lat2, lon2) {
    const dLat = (lat2 - lat1) * DEG_TO_RAD;
    const dLon = (lon2 - lon1) * DEG_TO_RAD;
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) *
        Math.sin(dLon / 2) ** 2;
    return EARTH_RADIUS * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Calculate bearing from point A to point B.
 * @returns {number} bearing in degrees [0, 360)
 */
export function bearing(lat1, lon1, lat2, lon2) {
    const dLon = (lon2 - lon1) * DEG_TO_RAD;
    const y = Math.sin(dLon) * Math.cos(lat2 * DEG_TO_RAD);
    const x =
        Math.cos(lat1 * DEG_TO_RAD) * Math.sin(lat2 * DEG_TO_RAD) -
        Math.sin(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.cos(dLon);
    const brng = Math.atan2(y, x) * RAD_TO_DEG;
    return (brng + 360) % 360;
}

/**
 * Shortest angular difference between two bearings.
 * @returns {number} difference in degrees [0, 180]
 */
export function angleDifference(a, b) {
    const diff = Math.abs(((a - b + 180) % 360) - 180);
    return diff;
}

/**
 * Minimum distance from a point to a polyline (array of [lat, lng] pairs).
 * Returns { distance, segmentIndex, nearestPoint }.
 */
export function pointToPolylineDistance(lat, lon, polyline) {
    let minDist = Infinity;
    let bestSegment = 0;

    for (let i = 0; i < polyline.length - 1; i++) {
        const dist = pointToSegmentDistance(
            lat, lon,
            polyline[i][0], polyline[i][1],
            polyline[i + 1][0], polyline[i + 1][1]
        );
        if (dist < minDist) {
            minDist = dist;
            bestSegment = i;
        }
    }

    return { distance: minDist, segmentIndex: bestSegment };
}

/**
 * Distance from a point to a line segment (all in lat/lng).
 */
function pointToSegmentDistance(plat, plon, lat1, lon1, lat2, lon2) {
    const A = plat - lat1;
    const B = plon - lon1;
    const C = lat2 - lat1;
    const D = lon2 - lon1;

    const dot = A * C + B * D;
    const lenSq = C * C + D * D;

    let param = lenSq !== 0 ? dot / lenSq : -1;
    param = Math.max(0, Math.min(1, param));

    const nearLat = lat1 + param * C;
    const nearLon = lon1 + param * D;

    return haversineDistance(plat, plon, nearLat, nearLon);
}

/**
 * Decode a polyline (precision 5 for OSRM, precision 6 for Valhalla).
 * @param {string} encoded
 * @param {number} precision - default 5
 * @returns {Array<[number, number]>} array of [lat, lng]
 */
export function decodePolyline(encoded, precision = 5) {
    const factor = 10 ** precision;
    const points = [];
    let index = 0;
    let lat = 0;
    let lng = 0;

    while (index < encoded.length) {
        let shift = 0;
        let result = 0;
        let byte;

        do {
            byte = encoded.charCodeAt(index++) - 63;
            result |= (byte & 0x1f) << shift;
            shift += 5;
        } while (byte >= 0x20);
        lat += (result & 1) ? ~(result >> 1) : (result >> 1);

        shift = 0;
        result = 0;
        do {
            byte = encoded.charCodeAt(index++) - 63;
            result |= (byte & 0x1f) << shift;
            shift += 5;
        } while (byte >= 0x20);
        lng += (result & 1) ? ~(result >> 1) : (result >> 1);

        points.push([lat / factor, lng / factor]);
    }

    return points;
}

/**
 * Create a small square polygon around a lat/lon point for Valhalla exclude_polygons.
 * @param {number} lat
 * @param {number} lon
 * @param {number} radiusMeters - half-side in meters (keep circumference small)
 * @returns {Array<[number, number]>} ring of [lon, lat] coordinates
 */
export function createExcludePolygon(lat, lon, radiusMeters = 28) {
    const dLat = radiusMeters / 111320;
    const dLon = radiusMeters / (111320 * Math.max(0.2, Math.cos(lat * DEG_TO_RAD)));
    return [
        [lon - dLon, lat - dLat],
        [lon + dLon, lat - dLat],
        [lon + dLon, lat + dLat],
        [lon - dLon, lat + dLat],
        [lon - dLon, lat - dLat],
    ];
}

/**
 * Format a distance in meters to a human-readable string.
 */
export function formatDistance(meters) {
    if (meters < 1000) return `${Math.round(meters)}m`;
    const mi = meters / 1609.344;
    return `${mi.toFixed(1)} mi`;
}

/**
 * Format seconds to a human-readable duration.
 */
export function formatDuration(seconds) {
    if (seconds < 60) return `${Math.round(seconds)}s`;
    const mins = Math.floor(seconds / 60);
    if (mins < 60) return `${mins} min`;
    const hrs = Math.floor(mins / 60);
    const remainMins = mins % 60;
    return `${hrs}h ${remainMins}m`;
}

/**
 * Get the bounding box of a polyline with a buffer (in degrees).
 */
export function getPolylineBounds(polyline, bufferDeg = 0.2) {
    let minLat = Infinity, maxLat = -Infinity;
    let minLon = Infinity, maxLon = -Infinity;

    for (const [lat, lon] of polyline) {
        minLat = Math.min(minLat, lat);
        maxLat = Math.max(maxLat, lat);
        minLon = Math.min(minLon, lon);
        maxLon = Math.max(maxLon, lon);
    }

    return {
        minLat: minLat - bufferDeg,
        maxLat: maxLat + bufferDeg,
        minLon: minLon - bufferDeg,
        maxLon: maxLon + bufferDeg,
    };
}

/**
 * Compute which DeFlock tiles are needed for a bounding box.
 * DeFlock uses 20-degree tiles.
 */
export function getTilesForBounds(bounds) {
    const tileSize = 20;
    const tiles = [];

    const minLatTile = Math.floor(bounds.minLat / tileSize) * tileSize;
    const maxLatTile = Math.floor(bounds.maxLat / tileSize) * tileSize;
    const minLonTile = Math.floor(bounds.minLon / tileSize) * tileSize;
    const maxLonTile = Math.floor(bounds.maxLon / tileSize) * tileSize;

    for (let lat = minLatTile; lat <= maxLatTile; lat += tileSize) {
        for (let lon = minLonTile; lon <= maxLonTile; lon += tileSize) {
            tiles.push({ lat, lon });
        }
    }

    return tiles;
}
