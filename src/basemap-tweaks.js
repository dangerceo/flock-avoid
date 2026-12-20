/**
 * Legibility overrides for OpenFreeMap's stock "dark" style, which draws roads
 * and labels almost black-on-black. Applied only to layers that exist, so a
 * different style (our own, later) is left untouched: set tweaks to none there.
 */
const TEXT_HALO = '#0b0f17';
const text = (color) => ({ 'text-color': color, 'text-halo-color': TEXT_HALO, 'text-halo-width': 1.2 });

export const OFM_DARK_TWEAKS = {
  background: { 'background-color': '#0b0f17' },
  water: { 'fill-color': '#0e1a2b' },
  waterway: { 'line-color': '#0e1a2b' },
  landcover_wood: { 'fill-color': '#0f1915' },
  landuse_park: { 'fill-color': '#0f1915' },
  landuse_residential: { 'fill-color': '#0d121b' },
  building: { 'fill-color': '#121926' },
  highway_path: { 'line-color': '#222b3a' },
  highway_minor: { 'line-color': '#2c3648' },
  highway_major_casing: { 'line-color': '#161d2a' },
  highway_major_inner: { 'line-color': '#3b475c' },
  highway_major_subtle: { 'line-color': '#3b475c' },
  highway_motorway_casing: { 'line-color': '#161d2a' },
  highway_motorway_inner: { 'line-color': '#5a6780' },
  highway_motorway_subtle: { 'line-color': '#5a6780' },
  railway: { 'line-color': '#2a3140' },
  boundary_state: { 'line-color': '#34405a' },
  'boundary_country_z0-4': { 'line-color': '#46557a' },
  'boundary_country_z5-': { 'line-color': '#46557a' },
  water_name: text('#5d7696'),
  highway_name_other: text('#8a96a8'),
  highway_name_motorway: text('#a3aec0'),
  place_other: text('#8a96a8'),
  place_suburb: text('#8a96a8'),
  place_village: text('#96a2b4'),
  place_town: text('#a3aec0'),
  place_city: text('#b6c0d0'),
  place_city_large: text('#c8d1df'),
  place_state: text('#7f8ba0'),
  place_country_other: text('#96a2b4'),
  place_country_minor: text('#96a2b4'),
  place_country_major: text('#b6c0d0'),
};

export function applyTweaks(map, tweaks) {
  for (const [layerId, paint] of Object.entries(tweaks || {})) {
    if (!map.getLayer(layerId)) continue;
    for (const [prop, value] of Object.entries(paint)) map.setPaintProperty(layerId, prop, value);
  }
}
