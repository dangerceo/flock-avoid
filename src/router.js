/**
 * Routing via OSRM with camera-avoidance scoring.
 */
import {
    decodePolyline,
    pointToPolylineDistance,
    bearing,
    angleDifference,
    getPolylineBounds,
} from './utils.js';
import { fetchCamerasForBounds } from './cameras.js';

const OSRM_URL = 'https://router.project-osrm.org/route/v1/driving';

// Camera avoidance parameters
const CAMERA_BUFFER_METERS = 60; // detection radius
const DIRECTION_CONE_DEG = 70; // half-angle of camera detection cone
const PROXIMITY_WEIGHT = true; // weight by 1/distance

/**
 * Fetch routes from OSRM between two points.
 * @returns {Array} array of route objects
 */
async function fetchOSRMRoutes(originLat, originLon, destLat, destLon) {
    const coords = `${originLon},${originLat};${destLon},${destLat}`;
    const params = new URLSearchParams({
        overview: 'full',
        geometries: 'polyline',
        alternatives: 'true',
        steps: 'true',
    });

    const res = await fetch(`${OSRM_URL}/${coords}?${params}`);
    if (!res.ok) throw new Error(`OSRM request failed: ${res.status}`);

    const data = await res.json();
    if (data.code !== 'Ok') throw new Error(`OSRM error: ${data.code}`);

    return data.routes.map((route, index) => ({
        index,
        distance: route.distance,
        duration: route.duration,
        polyline: decodePolyline(route.geometry),
        steps: route.legs?.[0]?.steps || [],
    }));
}

/**
 * Score a route by camera exposure.
 * Lower score = fewer cameras encountered = safer route.
 */
function scoreRoute(route, cameras) {
    let score = 0;
    const nearCameras = [];

    for (const camera of cameras) {
        const { distance, segmentIndex } = pointToPolylineDistance(
            camera.lat,
            camera.lon,
            route.polyline
        );

        if (distance > CAMERA_BUFFER_METERS) continue;

        // Check camera direction if available
        const dirTag = camera.tags?.direction;
        if (dirTag !== undefined && dirTag !== null && dirTag !== '') {
            const cameraDir = parseFloat(dirTag);
            if (!isNaN(cameraDir)) {
                // Get bearing of the route segment near the camera
                const seg = route.polyline[segmentIndex];
                const segNext = route.polyline[Math.min(segmentIndex + 1, route.polyline.length - 1)];
                const routeBearing = bearing(seg[0], seg[1], segNext[0], segNext[1]);

                // Camera needs to be roughly facing the road direction (or opposite)
                const diff = angleDifference(cameraDir, routeBearing);
                const diffReverse = angleDifference(cameraDir, (routeBearing + 180) % 360);
                const minDiff = Math.min(diff, diffReverse);

                if (minDiff > DIRECTION_CONE_DEG) {
                    continue; // Camera pointing away from this road segment
                }
            }
        }

        // Camera is within buffer and directionally relevant
        const cameraScore = PROXIMITY_WEIGHT
            ? 1 + (CAMERA_BUFFER_METERS - distance) / CAMERA_BUFFER_METERS
            : 1;

        score += cameraScore;
        nearCameras.push({
            ...camera,
            distanceToRoute: distance,
            segmentIndex,
        });
    }

    return { score, cameraCount: nearCameras.length, nearCameras };
}

/**
 * Main routing function: find normal and camera-avoiding routes.
 * @param {Object} origin - { lat, lon }
 * @param {Object} dest - { lat, lon }
 * @param {Function} onProgress - callback for status updates
 * @returns {Object} { normalRoute, safeRoute, cameras, allRoutes }
 */
export async function findRoutes(origin, dest, onProgress) {
    // Step 1: Get routes from OSRM
    onProgress?.('Calculating routes...');
    const routes = await fetchOSRMRoutes(origin.lat, origin.lon, dest.lat, dest.lon);

    if (routes.length === 0) {
        throw new Error('No routes found');
    }

    // Step 2: Get the combined bounds of all routes
    const allPoints = routes.flatMap(r => r.polyline);
    const bounds = getPolylineBounds(allPoints, 0.05);

    // Step 3: Fetch cameras in the route corridor
    onProgress?.('Loading camera data...');
    const cameras = await fetchCamerasForBounds(bounds, (loaded, total) => {
        onProgress?.(`Loading cameras... (${loaded}/${total} tiles)`);
    });

    onProgress?.(`Analyzing ${cameras.length} cameras...`);

    // Step 4: Score each route
    const scoredRoutes = routes.map(route => {
        const { score, cameraCount, nearCameras } = scoreRoute(route, cameras);
        return {
            ...route,
            cameraScore: score,
            cameraCount,
            nearCameras,
        };
    });

    // Step 5: Pick best and worst
    scoredRoutes.sort((a, b) => a.cameraScore - b.cameraScore);

    const safeRoute = scoredRoutes[0];
    // The "normal" route is the fastest (shortest duration) that isn't the safe route
    const normalRoute =
        scoredRoutes.length > 1
            ? scoredRoutes.reduce((best, r) =>
                r.index !== safeRoute.index && r.duration < best.duration ? r : best
                , scoredRoutes[scoredRoutes.length - 1])
            : safeRoute;

    return {
        normalRoute: normalRoute.index === safeRoute.index ? null : normalRoute,
        safeRoute,
        cameras,
        allRoutes: scoredRoutes,
    };
}
