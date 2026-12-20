/**
 * Geocoding via Nominatim (OpenStreetMap).
 */

import { mapservice } from './mapservice.js';
import { politeFetch } from './net.js';

const NOMINATIM_URL = mapservice.geocodeUrl;

let debounceTimer = null;

/**
 * Search for addresses matching a query string.
 * @param {string} query
 * @returns {Promise<Array>} array of { display_name, lat, lon }
 */
export async function geocodeSearch(query) {
    if (!query || query.length < 3) return [];

    const params = new URLSearchParams({
        q: query,
        format: 'json',
        addressdetails: '1',
        limit: '5',
        countrycodes: 'us',
    });

    try {
        const res = await politeFetch(`${NOMINATIM_URL}/search?${params}`, {
            headers: { 'Accept': 'application/json' },
        });

        if (!res.ok) return [];
        const data = await res.json();

        return data.map(item => ({
            displayName: item.display_name,
            shortName: formatShortName(item),
            lat: parseFloat(item.lat),
            lon: parseFloat(item.lon),
        }));
    } catch (e) {
        console.warn('Geocoding failed:', e);
        return [];
    }
}

/**
 * Create a shorter display name from Nominatim result.
 */
function formatShortName(item) {
    const parts = item.display_name.split(',').map(s => s.trim());
    if (parts.length >= 3) {
        return `${parts[0]}, ${parts[1]}, ${parts[2]}`;
    }
    return item.display_name;
}

/**
 * Set up autocomplete for an input element.
 * @param {HTMLInputElement} input
 * @param {HTMLElement} dropdown
 * @param {Function} onSelect - callback({ displayName, shortName, lat, lon })
 */
export function setupAutocomplete(input, dropdown, onSelect) {
    let selectedData = null;

    input.addEventListener('input', () => {
        selectedData = null;
        clearTimeout(debounceTimer);

        const query = input.value.trim();
        if (query.length < 3) {
            dropdown.classList.remove('active');
            dropdown.innerHTML = '';
            return;
        }

        debounceTimer = setTimeout(async () => {
            const results = await geocodeSearch(query);

            if (results.length === 0) {
                dropdown.classList.remove('active');
                dropdown.innerHTML = '';
                return;
            }

            dropdown.innerHTML = results
                .map(
                    (r, i) => `
          <div class="suggestion-item" data-index="${i}">
            <div class="suggestion-name">${escapeHtml(r.shortName)}</div>
            <div class="suggestion-detail">${escapeHtml(r.displayName)}</div>
          </div>
        `
                )
                .join('');

            dropdown.classList.add('active');

            dropdown.querySelectorAll('.suggestion-item').forEach((el, i) => {
                el.addEventListener('click', () => {
                    const result = results[i];
                    input.value = result.shortName;
                    selectedData = result;
                    dropdown.classList.remove('active');
                    onSelect(result);
                });
            });
        }, 300);
    });

    // Close dropdown when clicking outside
    document.addEventListener('click', (e) => {
        if (!input.contains(e.target) && !dropdown.contains(e.target)) {
            dropdown.classList.remove('active');
        }
    });

    // Expose method to get selected data
    input._getSelectedData = () => selectedData;
    input._setSelectedData = (data) => { selectedData = data; };
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}
