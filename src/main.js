/**
 * DeFlock Router — Main entry point.
 * Wires up map, geocoding, and routing.
 */
import { initMap, displayCameras, displayRoutes, clearMap } from './map.js';
import { setupAutocomplete } from './geocoder.js';
import { findRoutes } from './router.js';
import { formatDistance, formatDuration } from './utils.js';

// State
let originData = null;
let destData = null;

// DOM elements
const originInput = document.getElementById('origin-input');
const destInput = document.getElementById('dest-input');
const originSuggestions = document.getElementById('origin-suggestions');
const destSuggestions = document.getElementById('dest-suggestions');
const swapBtn = document.getElementById('swap-btn');
const routeBtn = document.getElementById('route-btn');
const routePanel = document.getElementById('route-panel');
const closeRoutePanel = document.getElementById('close-route-panel');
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

// Initialize map
initMap('map');

// Set up autocomplete
setupAutocomplete(originInput, originSuggestions, (result) => {
  originData = { lat: result.lat, lon: result.lon };
  updateRouteButton();
});

setupAutocomplete(destInput, destSuggestions, (result) => {
  destData = { lat: result.lat, lon: result.lon };
  updateRouteButton();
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

// Close route panel
closeRoutePanel.addEventListener('click', () => {
  routePanel.classList.add('hidden');
  clearMap();
});

// Enable route button when both inputs have data
function updateRouteButton() {
  routeBtn.disabled = !(originData && destData);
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

    // Show camera stats
    cameraStats.classList.remove('hidden');
    camerasLoadedText.textContent = `${cameras.length} cameras in route area`;

    // Build set of cameras the normal route hits but safe route avoids
    const normalCameraIds = normalRoute
      ? new Set(normalRoute.nearCameras.map(c => c.id))
      : new Set();
    const safeCameraIds = new Set(safeRoute.nearCameras.map(c => c.id));
    const avoidedIds = new Set([...normalCameraIds].filter(id => !safeCameraIds.has(id)));

    // Display on map
    displayCameras(cameras, avoidedIds);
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
        const timeVerb = extraTime > 0 ? 'adding' : 'saving';
        let tradeoff = '';
        if (extraDist <= 0 && extraTime <= 0) {
          tradeoff = `while also being ${formatDistance(Math.abs(extraDist))} shorter and ${formatDuration(Math.abs(extraTime))} faster`;
        } else if (extraDist > 0) {
          tradeoff = `by ${distVerb} ${formatDistance(Math.abs(extraDist))} and ${formatDuration(Math.abs(extraTime))}`;
        } else {
          tradeoff = `while saving ${formatDistance(Math.abs(extraDist))} but adding ${formatDuration(Math.abs(extraTime))}`;
        }
        routeSummary.innerHTML = `
          The privacy route avoids <span class="highlight">${avoided} camera${avoided !== 1 ? 's' : ''}</span>
          ${tradeoff}.
        `;
      } else if (avoided === 0) {
        routeSummary.innerHTML = `
          Both routes encounter the same number of cameras. The privacy route is the
          <span class="highlight">lowest exposure</span> option based on proximity scoring.
        `;
      } else {
        routeSummary.innerHTML = `
          The privacy route has <span class="highlight">lower camera exposure</span> based on
          proximity and directional analysis, even though camera counts are similar.
        `;
      }
    } else {
      routeSummary.innerHTML = `
        Only one route available. It passes <span class="highlight">${safeRoute.cameraCount} camera${safeRoute.cameraCount !== 1 ? 's' : ''}</span>.
      `;
    }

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
