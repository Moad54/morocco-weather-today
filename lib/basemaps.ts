/**
 * Free basemap tiles, verified live 2026-12-23 (real image bytes, no watermark).
 *
 * CARTO basemaps (basemaps.cartocdn.com) now serve "API KEY REQUIRED"
 * watermark tiles with HTTP 200, so they must never be used here — the
 * fallback chains cannot detect them because the tiles "load" fine.
 *
 * Primary: Esri World Dark Gray (base + reference labels/boundaries),
 * free with attribution. Fallback: OpenStreetMap standard raster.
 */
export const ESRI_DARK_BASE =
  "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}";
export const ESRI_DARK_REF =
  "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}";
export const ESRI_ATTRIBUTION =
  "Tiles © Esri — Esri, DeLorme, NAVTEQ, © OpenStreetMap contributors";
export const OSM_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const OSM_ATTRIBUTION = "© OpenStreetMap contributors";
/** Extra free raster hosts for the fallback chain (verified live 2026-12-23, real PNG bytes). */
export const WIKIMEDIA_TILES = "https://maps.wikimedia.org/osm-intl/{z}/{x}/{y}.png";
export const WIKIMEDIA_ATTRIBUTION = "Wikimedia maps © OpenStreetMap contributors";
export const OPENTOPO_TILES = "https://a.tile.opentopomap.org/{z}/{x}/{y}.png";
export const OPENTOPO_ATTRIBUTION = "© OpenTopoMap (CC-BY-SA) © OpenStreetMap contributors";
