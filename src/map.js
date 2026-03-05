/**
 * Leaflet map setup and rendering.
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

let map = null;
let cameraLayer = null;
let routeLayer = null;
let markerLayer = null;

// Dark Carto tiles
const TILE_URL = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
const TILE_ATTRIBUTION =
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/">CARTO</a> | Camera data: <a href="https://deflock.org">DeFlock</a>';

/**
 * Initialize the Leaflet map.
 */
export function initMap(containerId) {
    map = L.map(containerId, {
        center: [39.5, -98.35], // Center of US
        zoom: 5,
        zoomControl: true,
        attributionControl: true,
    });

    L.tileLayer(TILE_URL, {
        attribution: TILE_ATTRIBUTION,
        subdomains: 'abcd',
        maxZoom: 19,
    }).addTo(map);

    // Move zoom control to bottom-right
    map.zoomControl.setPosition('bottomright');

    // Create layer groups
    cameraLayer = L.layerGroup().addTo(map);
    routeLayer = L.layerGroup().addTo(map);
    markerLayer = L.layerGroup().addTo(map);

    return map;
}

/**
 * Display cameras on the map.
 * @param {Array} cameras - array of { id, lat, lon, tags }
 * @param {Set} avoidedIds - set of camera IDs that the safe route avoids
 */
export function displayCameras(cameras, avoidedIds = new Set()) {
    cameraLayer.clearLayers();

    for (const cam of cameras) {
        const isAvoided = avoidedIds.has(cam.id);
        const direction = cam.tags?.direction;

        // Create marker HTML
        let markerHtml = `<div class="camera-marker${isAvoided ? ' camera-avoided' : ''}">`;
        if (direction !== undefined && direction !== null && direction !== '') {
            const dir = parseFloat(direction);
            if (!isNaN(dir)) {
                markerHtml += `<div class="camera-direction" style="transform: rotate(${dir}deg)"></div>`;
            }
        }
        markerHtml += '</div>';

        const icon = L.divIcon({
            className: 'camera-icon-wrapper',
            html: markerHtml,
            iconSize: [10, 10],
            iconAnchor: [5, 5],
        });

        const marker = L.marker([cam.lat, cam.lon], { icon });

        // Popup
        const manufacturer = cam.tags?.manufacturer || 'Unknown';
        const operator = cam.tags?.operator || 'Unknown';
        const dirStr = direction !== undefined && direction !== '' ? `${direction}°` : 'Unknown';

        marker.bindPopup(`
      <div class="camera-popup-title">${escapeHtml(manufacturer)}</div>
      <div class="camera-popup-detail">
        <strong>Operator:</strong> ${escapeHtml(operator)}<br>
        <strong>Direction:</strong> ${dirStr}<br>
        <strong>ID:</strong> ${cam.id}
      </div>
    `);

        marker.addTo(cameraLayer);
    }
}

/**
 * Display routes on the map.
 * @param {Object|null} normalRoute
 * @param {Object} safeRoute
 */
export function displayRoutes(normalRoute, safeRoute) {
    routeLayer.clearLayers();
    markerLayer.clearLayers();

    // Draw normal route (if different from safe route)
    if (normalRoute) {
        const normalLine = L.polyline(normalRoute.polyline, {
            color: '#f87171',
            weight: 4,
            opacity: 0.6,
            dashArray: '10, 8',
            className: 'normal-route-line',
        });
        normalLine.addTo(routeLayer);
    }

    // Draw safe route
    const safeLine = L.polyline(safeRoute.polyline, {
        color: '#34d399',
        weight: 5,
        opacity: 0.85,
    });
    safeLine.addTo(routeLayer);

    // Origin marker
    const originCoord = safeRoute.polyline[0];
    const originIcon = L.divIcon({
        className: '',
        html: `<div style="
      width: 16px; height: 16px;
      background: #22d3ee;
      border: 3px solid rgba(34, 211, 238, 0.4);
      border-radius: 50%;
      box-shadow: 0 0 12px rgba(34, 211, 238, 0.4);
    "></div>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
    });
    L.marker(originCoord, { icon: originIcon }).addTo(markerLayer);

    // Destination marker
    const destCoord = safeRoute.polyline[safeRoute.polyline.length - 1];
    const destIcon = L.divIcon({
        className: '',
        html: `<div style="
      width: 16px; height: 16px;
      background: #fb923c;
      border: 3px solid rgba(251, 146, 60, 0.4);
      border-radius: 50%;
      box-shadow: 0 0 12px rgba(251, 146, 60, 0.4);
    "></div>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
    });
    L.marker(destCoord, { icon: destIcon }).addTo(markerLayer);

    // Fit map to show both routes
    const allPoints = [
        ...(normalRoute ? normalRoute.polyline : []),
        ...safeRoute.polyline,
    ];
    const bounds = L.latLngBounds(allPoints);
    map.fitBounds(bounds, { padding: [80, 80] });
}

/**
 * Clear all overlays from the map.
 */
export function clearMap() {
    cameraLayer?.clearLayers();
    routeLayer?.clearLayers();
    markerLayer?.clearLayers();
}

/**
 * Get the map instance.
 */
export function getMap() {
    return map;
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}
