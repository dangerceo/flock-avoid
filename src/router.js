/**
 * Routing via Valhalla (active polygon avoidance) + OSRM with camera-avoidance scoring.
 */
import {
  decodePolyline,
  pointToPolylineDistance,
  bearing,
  angleDifference,
  getPolylineBounds,
  createExcludePolygon,
  haversineDistance,
} from './utils.js';
import { fetchCamerasForBounds } from './cameras.js';
import { mapservice } from './mapservice.js';
import { politeFetch } from './net.js';

const OSRM_URL = mapservice.osrmUrl;
const VALHALLA_URL = mapservice.valhallaUrl;
// The routing server rejects requests with more exclusion polygons than this.
const MAX_EXCLUDE_POLYGONS = mapservice.maxExcludePolygons;

// Camera avoidance parameters
const CAMERA_BUFFER_METERS = 65; // detection radius around route
const DIRECTION_CONE_DEG = 70; // half-angle of camera detection cone
const PROXIMITY_WEIGHT = true; // weight closer cameras higher

/**
 * Fetch routes from OSRM between two points.
 * @returns {Promise<Array>} array of route objects
 */
async function fetchOSRMRoutes(originLat, originLon, destLat, destLon) {
  const coords = `${originLon},${originLat};${destLon},${destLat}`;
  const params = new URLSearchParams({
    overview: 'full',
    geometries: 'polyline',
    alternatives: 'true',
    steps: 'true',
  });

  const res = await politeFetch(`${OSRM_URL}/${coords}?${params}`);
  if (!res.ok) throw new Error(`OSRM request failed: ${res.status}`);

  const data = await res.json();
  if (data.code !== 'Ok') throw new Error(`OSRM error: ${data.code}`);

  return data.routes.map((route, index) => ({
    id: `osrm-${index}`,
    source: 'osrm',
    distance: route.distance,
    duration: route.duration,
    polyline: decodePolyline(route.geometry, 5),
    steps: (route.legs?.[0]?.steps || []).map(s => ({
      instruction: s.maneuver?.type
        ? `${s.maneuver.type}${s.maneuver.modifier ? ' ' + s.maneuver.modifier : ''}${s.name ? ' onto ' + s.name : ''}`
        : s.name || 'Continue',
      distance: s.distance,
      duration: s.duration,
    })),
  }));
}

/**
 * Convert a Valhalla trip object into our normalized route structure.
 */
function parseValhallaTrip(trip, id, source = 'valhalla') {
  const leg = trip.legs?.[0];
  if (!leg) return null;
  const polyline = decodePolyline(leg.shape, 6);
  const distance = (trip.summary?.length || 0) * 1000; // km -> m
  const duration = trip.summary?.time || 0;
  const steps = (leg.maneuvers || []).map(m => ({
    instruction: m.instruction || 'Continue',
    distance: (m.length || 0) * 1000,
    duration: m.time || 0,
  }));
  return {
    id,
    source,
    distance,
    duration,
    polyline,
    steps,
  };
}

/**
 * Fetch routes from Valhalla with optional exclude_polygons and alternates.
 */
async function fetchValhallaRoutes(origin, dest, excludePolygons = [], alternates = 2) {
  const body = {
    locations: [
      { lat: origin.lat, lon: origin.lon },
      { lat: dest.lat, lon: dest.lon },
    ],
    costing: 'auto',
    units: 'kilometers',
  };

  if (alternates > 0) {
    body.alternates = alternates;
  }

  if (excludePolygons.length > 0) {
    body.exclude_polygons = excludePolygons;
  }

  const res = await politeFetch(VALHALLA_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`Valhalla HTTP ${res.status}`);
  }

  const data = await res.json();
  const routes = [];

  if (data.trip) {
    const main = parseValhallaTrip(
      data.trip,
      excludePolygons.length > 0 ? `valhalla-avoid-${excludePolygons.length}` : 'valhalla-0',
      excludePolygons.length > 0 ? 'valhalla-avoid' : 'valhalla'
    );
    if (main) routes.push(main);
  }

  if (Array.isArray(data.alternates)) {
    data.alternates.forEach((alt, idx) => {
      if (alt.trip) {
        const parsed = parseValhallaTrip(alt.trip, `valhalla-alt-${idx + 1}`, 'valhalla');
        if (parsed) routes.push(parsed);
      }
    });
  }

  return routes;
}

/**
 * Score a route by camera exposure.
 * Lower score = fewer cameras encountered = safer route.
 */
export function scoreRoute(route, cameras) {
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
 * Deduplicate cameras that are very close together (<45m) and keep those
 * safely away (>120m) from origin/destination so we don't block endpoints,
 * capped at maxPolygons (the routing server's limit on exclusion polygons).
 * Returns { polygons, wanted }: wanted is how many distinct cameras we would
 * have excluded with no cap, so the caller can tell the user when it was cut.
 */
function buildCameraExcludePolygons(nearCameras, origin, dest, maxPolygons = MAX_EXCLUDE_POLYGONS) {
  const candidates = nearCameras
    .filter(c => {
      const distOrigin = haversineDistance(c.lat, c.lon, origin.lat, origin.lon);
      const distDest = haversineDistance(c.lat, c.lon, dest.lat, dest.lon);
      return distOrigin > 120 && distDest > 120;
    })
    .sort((a, b) => a.distanceToRoute - b.distanceToRoute);

  const distinct = [];
  for (const cam of candidates) {
    const tooClose = distinct.some(
      s => haversineDistance(cam.lat, cam.lon, s.lat, s.lon) < 45
    );
    if (!tooClose) {
      distinct.push(cam);
    }
  }

  return {
    polygons: distinct.slice(0, maxPolygons).map(c => createExcludePolygon(c.lat, c.lon, 28)),
    wanted: distinct.length,
  };
}

/**
 * Main routing function: find normal and camera-avoiding routes.
 * @param {Object} origin - { lat, lon }
 * @param {Object} dest - { lat, lon }
 * @param {Function} onProgress - callback for status updates
 * @returns {Promise<Object>} { normalRoute, safeRoute, cameras, cameraData, avoidance, allRoutes }
 */
export async function findRoutes(origin, dest, onProgress) {
  onProgress?.('Calculating baseline & alternative routes...');

  const [osrmRes, valhallaRes] = await Promise.allSettled([
    fetchOSRMRoutes(origin.lat, origin.lon, dest.lat, dest.lon),
    fetchValhallaRoutes(origin, dest, [], 2),
  ]);

  const initialRoutes = [];
  if (osrmRes.status === 'fulfilled') initialRoutes.push(...osrmRes.value);
  if (valhallaRes.status === 'fulfilled') initialRoutes.push(...valhallaRes.value);

  if (initialRoutes.length === 0) {
    throw new Error('No routes found between the selected points.');
  }

  // Get combined bounds of all candidate routes
  const allPoints = initialRoutes.flatMap(r => r.polyline);
  const bounds = getPolylineBounds(allPoints, 0.06);

  // Fetch cameras in the route corridor
  onProgress?.('Loading DeFlock ALPR camera data...');
  const { cameras, dataDate, stale } = await fetchCamerasForBounds(bounds, (loaded, total) => {
    onProgress?.(`Loading cameras... (${loaded}/${total} regions)`);
  });

  onProgress?.(`Scoring ${initialRoutes.length} routes against ${cameras.length} cameras...`);

  // Score initial routes
  const scoredRoutes = initialRoutes.map(route => {
    const { score, cameraCount, nearCameras } = scoreRoute(route, cameras);
    return {
      ...route,
      cameraScore: score,
      cameraCount,
      nearCameras,
    };
  });

  // Identify the fastest standard route as our baseline "normalRoute"
  const fastestStandard = [...scoredRoutes].sort((a, b) => a.duration - b.duration)[0];

  // If the fastest route (or best route so far) hits cameras, actively compute
  // a camera-avoiding route via Valhalla's exclude_polygons!
  const bestInitial = [...scoredRoutes].sort((a, b) => a.cameraScore - b.cameraScore)[0];

  // What active avoidance actually did, so the UI never overstates it.
  const avoidance = { wanted: 0, excluded: 0, limit: MAX_EXCLUDE_POLYGONS, failed: false, blocked: false };

  if (fastestStandard.cameraCount > 0) {
    onProgress?.(`Actively routing around ${fastestStandard.cameraCount} ALPR cameras...`);
    const encounteredToAvoid = [...fastestStandard.nearCameras];
    if (bestInitial.id !== fastestStandard.id) {
      encounteredToAvoid.push(...bestInitial.nearCameras);
    }

    const { polygons, wanted } = buildCameraExcludePolygons(encounteredToAvoid, origin, dest);
    avoidance.wanted = wanted;
    avoidance.excluded = polygons.length;
    if (polygons.length > 0) {
      let avoidedRoutes = await fetchValhallaRoutes(origin, dest, polygons, 1).catch(() => null);
      if (!avoidedRoutes && polygons.length > 4) {
        // Fallback if excluding all cameras blocks a bridge/chokepoint: try excluding the closest half
        const halfPolygons = polygons.slice(0, Math.max(4, Math.floor(polygons.length / 2)));
        avoidedRoutes = await fetchValhallaRoutes(origin, dest, halfPolygons, 1).catch(() => null);
        if (avoidedRoutes) {
          avoidance.excluded = halfPolygons.length;
          avoidance.blocked = true; // excluding every camera left no drivable route
        }
      }
      if (!avoidedRoutes) {
        avoidance.failed = true;
        avoidance.excluded = 0;
      }

      if (avoidedRoutes) {
        for (const ar of avoidedRoutes) {
          const { score, cameraCount, nearCameras } = scoreRoute(ar, cameras);
          scoredRoutes.push({
            ...ar,
            cameraScore: score,
            cameraCount,
            nearCameras,
          });

          // Second pass: if the avoided route hit new cameras along the detour, exclude both sets!
          if (cameraCount > 0 && cameraCount < fastestStandard.cameraCount) {
            const combinedCams = [...encounteredToAvoid, ...nearCameras];
            const pass2 = buildCameraExcludePolygons(combinedCams, origin, dest);
            const polygonsPass2 = pass2.polygons;
            avoidance.wanted = Math.max(avoidance.wanted, pass2.wanted);
            if (polygonsPass2.length > polygons.length) {
              const pass2Routes = await fetchValhallaRoutes(origin, dest, polygonsPass2, 0).catch(() => []);
              for (const p2r of pass2Routes) {
                const s2 = scoreRoute(p2r, cameras);
                scoredRoutes.push({
                  ...p2r,
                  id: 'valhalla-avoid-pass2',
                  cameraScore: s2.score,
                  cameraCount: s2.cameraCount,
                  nearCameras: s2.nearCameras,
                });
              }
            }
          }
        }
      }
    }
  }

  // Sort all candidate routes by lowest camera exposure, then shortest duration
  scoredRoutes.sort((a, b) => {
    if (Math.abs(a.cameraScore - b.cameraScore) > 0.01) {
      return a.cameraScore - b.cameraScore;
    }
    return a.duration - b.duration;
  });

  const safeRoute = scoredRoutes[0];
  const normalRoute = fastestStandard;

  const isSameRoute =
    normalRoute.id === safeRoute.id ||
    (normalRoute.cameraCount === safeRoute.cameraCount &&
      Math.abs(normalRoute.distance - safeRoute.distance) < 50);

  return {
    normalRoute: isSameRoute ? null : normalRoute,
    safeRoute,
    cameras,
    cameraData: { dataDate, stale },
    avoidance,
    allRoutes: scoredRoutes,
  };
}
