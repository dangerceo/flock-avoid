/**
 * DeFlock Router — Main entry point.
 * Wires up map, geocoding, presets, map-click selection, and active camera-avoidance routing.
 */
import { initMap, displayCameras, displayRoutes, clearMap, getMap } from './map.js';
import { setupAutocomplete } from './geocoder.js';
import { findRoutes } from './router.js';
import { fetchCamerasForBounds } from './cameras.js';
import { formatDistance, formatDuration } from './utils.js';

// State
let originData = null;
let destData = null;
let currentSafeRoute = null;
let currentNormalRoute = null;
let nextClickTarget = 'origin'; // alternates 'origin' -> 'dest' on map click

// Preset routes in high-density ALPR areas
const PRESETS = {
  sf: {
    originName: 'San Francisco Civic Center, CA',
    origin: { lat: 37.7793, lon: -122.4193 },
    destName: '24th St Mission, San Francisco, CA',
    dest: { lat: 37.7522, lon: -122.4184 },
  },
  la: {
    originName: 'Downtown Los Angeles, CA',
    origin: { lat: 34.0522, lon: -118.2437 },
    destName: 'Santa Monica Pier, CA',
    dest: { lat: 34.0092, lon: -118.4976 },
  },
  atl: {
    originName: 'Midtown Atlanta, GA',
    origin: { lat: 33.7833, lon: -84.3831 },
    destName: 'Decatur Square, GA',
    dest: { lat: 33.7748, lon: -84.2963 },
  },
};

// DOM elements
const originInput = document.getElementById('origin-input');
const destInput = document.getElementById('dest-input');
const originSuggestions = document.getElementById('origin-suggestions');
const destSuggestions = document.getElementById('dest-suggestions');
const swapBtn = document.getElementById('swap-btn');
const routeBtn = document.getElementById('route-btn');
const scanViewportBtn = document.getElementById('scan-viewport-btn');
const routePanel = document.getElementById('route-panel');
const closeRoutePanel = document.getElementById('close-route-panel');
const toggleStepsBtn = document.getElementById('toggle-steps-btn');
const routeStepsEl = document.getElementById('route-steps');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingText = document.getElementById('loading-text');
const cameraStats = document.getElementById('camera-stats');
const camerasLoadedText = document.getElementById('cameras-loaded');

// Route stats elements
const normalDistance = document.getElementById('normal-distance');
const normalTime = document.getElementById('normal-time');
const normalCameras = document.getElementById('normal-cameras');
const safeDistance = document.getElementById('safe-distance');
const safeTime = document.getElementById('safe-time');
const safeCameras = document.getElementById('safe-cameras');
const routeSummary = document.getElementById('route-summary');
const normalRouteCard = document.getElementById('normal-route-card');
const safeRouteCard = document.getElementById('safe-route-card');

// Initialize map
const map = initMap('map');

// Map click sets origin or destination
map.on('click', (e) => {
  const { lat, lng } = e.latlng;
  const label = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

  if (!originData || (originData && destData && nextClickTarget === 'origin')) {
    originData = { lat, lon: lng };
    originInput.value = label;
    nextClickTarget = 'dest';
  } else {
    destData = { lat, lon: lng };
    destInput.value = label;
    nextClickTarget = 'origin';
  }
  updateRouteButton();
});

// Set up autocomplete
setupAutocomplete(originInput, originSuggestions, (result) => {
  originData = { lat: result.lat, lon: result.lon };
  updateRouteButton();
});

setupAutocomplete(destInput, destSuggestions, (result) => {
  destData = { lat: result.lat, lon: result.lon };
  updateRouteButton();
});

// Preset buttons
document.querySelectorAll('.preset-chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.preset;
    const preset = PRESETS[key];
    if (!preset) return;

    originInput.value = preset.originName;
    originData = { ...preset.origin };
    destInput.value = preset.destName;
    destData = { ...preset.dest };
    updateRouteButton();
    calculateRoute();
  });
});

// Scan Map Area button
scanViewportBtn?.addEventListener('click', async () => {
  const b = map.getBounds();
  const bounds = {
    minLat: b.getSouth(),
    maxLat: b.getNorth(),
    minLon: b.getWest(),
    maxLon: b.getEast(),
  };

  loadingOverlay.classList.remove('hidden');
  loadingText.textContent = 'Scanning map area for ALPR cameras...';

  try {
    const cams = await fetchCamerasForBounds(bounds);
    const capped = cams.slice(0, 1500);
    displayCameras(capped, new Set());
    cameraStats.classList.remove('hidden');
    camerasLoadedText.textContent =
      cams.length > 1500
        ? `${cams.length} cameras in view (showing 1,500)`
        : `${cams.length} cameras in view`;
  } catch (err) {
    console.error('Failed scanning viewport:', err);
  } finally {
    loadingOverlay.classList.add('hidden');
  }
});

// Swap button
swapBtn.addEventListener('click', () => {
  const tempVal = originInput.value;
  const tempData = originData;
  originInput.value = destInput.value;
  originData = destData;
  destInput.value = tempVal;
  destData = tempData;
  updateRouteButton();
});

// Route button
routeBtn.addEventListener('click', calculateRoute);

// Toggle turn-by-turn steps
toggleStepsBtn?.addEventListener('click', () => {
  routeStepsEl.classList.toggle('hidden');
});

// Route card click switches displayed steps
normalRouteCard?.addEventListener('click', () => {
  if (!currentNormalRoute) return;
  normalRouteCard.classList.add('active-card');
  safeRouteCard.classList.remove('active-card');
  renderSteps(currentNormalRoute, 'Fastest Standard Route');
});

safeRouteCard?.addEventListener('click', () => {
  if (!currentSafeRoute) return;
  safeRouteCard.classList.add('active-card');
  normalRouteCard.classList.remove('active-card');
  renderSteps(currentSafeRoute, 'Privacy Route (Recommended)');
});

// Close route panel
closeRoutePanel.addEventListener('click', () => {
  routePanel.classList.add('hidden');
  clearMap();
});

// Enable route button when both inputs have data
function updateRouteButton() {
  routeBtn.disabled = !(originData && destData);
}

function renderSteps(route, title) {
  if (!routeStepsEl || !route?.steps?.length) return;
  const rows = route.steps
    .filter(s => s.distance > 5 || s.instruction)
    .map(
      (s, idx) => `
      <div class="step-row">
        <span><strong>${idx + 1}.</strong> ${escapeHtml(s.instruction)}</span>
        <span class="step-dist">${formatDistance(s.distance)}</span>
      </div>
    `
    )
    .join('');
  routeStepsEl.innerHTML = `<div style="margin-bottom:6px;font-weight:600;color:var(--text-primary)">${escapeHtml(title)}</div>${rows}`;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

// Main routing flow
async function calculateRoute() {
  if (!originData || !destData) return;

  // Show loading
  loadingOverlay.classList.remove('hidden');
  routePanel.classList.add('hidden');

  try {
    const result = await findRoutes(originData, destData, (text) => {
      loadingText.textContent = text;
    });

    const { normalRoute, safeRoute, cameras } = result;
    currentNormalRoute = normalRoute || safeRoute;
    currentSafeRoute = safeRoute;

    // Show camera stats
    cameraStats.classList.remove('hidden');
    camerasLoadedText.textContent = `${cameras.length} cameras in route corridor`;

    // Build set of cameras the normal route hits but safe route avoids
    const normalCameraIds = normalRoute
      ? new Set(normalRoute.nearCameras.map(c => c.id))
      : new Set();
    const safeCameraIds = new Set(safeRoute.nearCameras.map(c => c.id));
    const avoidedIds = new Set([...normalCameraIds].filter(id => !safeCameraIds.has(id)));

    // Display on map (cap marker rendering to 1500 to keep DOM responsive on cross-state routes)
    const prioritizedCameras = [
      ...cameras.filter(c => normalCameraIds.has(c.id) || safeCameraIds.has(c.id)),
      ...cameras.filter(c => !normalCameraIds.has(c.id) && !safeCameraIds.has(c.id)),
    ].slice(0, 1500);

    displayCameras(prioritizedCameras, avoidedIds);
    displayRoutes(normalRoute, safeRoute);

    // Update stats panel
    if (normalRoute) {
      normalDistance.textContent = formatDistance(normalRoute.distance);
      normalTime.textContent = formatDuration(normalRoute.duration);
      normalCameras.textContent = normalRoute.cameraCount;
    } else {
      normalDistance.textContent = formatDistance(safeRoute.distance);
      normalTime.textContent = formatDuration(safeRoute.duration);
      normalCameras.textContent = safeRoute.cameraCount;
    }

    safeDistance.textContent = formatDistance(safeRoute.distance);
    safeTime.textContent = formatDuration(safeRoute.duration);
    safeCameras.textContent = safeRoute.cameraCount;

    // Build summary
    if (normalRoute) {
      const avoided = normalRoute.cameraCount - safeRoute.cameraCount;
      const extraDist = safeRoute.distance - normalRoute.distance;
      const extraTime = safeRoute.duration - normalRoute.duration;

      if (avoided > 0) {
        const distVerb = extraDist > 0 ? 'adding' : 'saving';
        let tradeoff = '';
        if (extraDist <= 0 && extraTime <= 0) {
          tradeoff = `while also being ${formatDistance(Math.abs(extraDist))} shorter and ${formatDuration(Math.abs(extraTime))} faster`;
        } else if (extraDist > 0) {
          tradeoff = `by ${distVerb} ${formatDistance(Math.abs(extraDist))} and ${formatDuration(Math.abs(extraTime))}`;
        } else {
          tradeoff = `while saving ${formatDistance(Math.abs(extraDist))} but adding ${formatDuration(Math.abs(extraTime))}`;
        }
        routeSummary.innerHTML = `
          Active routing avoids <span class="highlight">${avoided} ALPR camera${avoided !== 1 ? 's' : ''}</span>
          (${normalRoute.cameraCount} → ${safeRoute.cameraCount}) ${tradeoff}.
        `;
      } else if (avoided === 0) {
        routeSummary.innerHTML = `
          Both routes encounter the same number of cameras. The privacy route is the
          <span class="highlight">lowest exposure</span> option based on proximity & directional cone scoring.
        `;
      } else {
        routeSummary.innerHTML = `
          The privacy route has <span class="highlight">lower camera exposure</span> based on
          proximity and directional analysis.
        `;
      }
    } else {
      routeSummary.innerHTML = `
        The optimal route already has the lowest possible camera exposure (<span class="highlight">${safeRoute.cameraCount} camera${safeRoute.cameraCount !== 1 ? 's' : ''}</span>).
      `;
    }

    safeRouteCard.classList.add('active-card');
    normalRouteCard.classList.remove('active-card');
    renderSteps(safeRoute, 'Privacy Route (Recommended)');

    // Show route panel
    routePanel.classList.remove('hidden');
  } catch (err) {
    console.error('Routing failed:', err);
    loadingText.textContent = `Error: ${err.message}`;
    await new Promise(r => setTimeout(r, 2000));
  } finally {
    loadingOverlay.classList.add('hidden');
  }
}
