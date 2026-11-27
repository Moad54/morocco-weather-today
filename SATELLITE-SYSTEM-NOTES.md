# Satellite & Radar integration notes

## Implemented in this package
- New `/satellite` route with a responsive Leaflet dashboard.
- NASA GIBS MODIS Terra, MODIS Aqua and VIIRS SNPP true-colour imagery using public WMTS-compatible XYZ tiles. Date selection, opacity, city search, locate, zoom and return-to-Morocco controls are included.
- RainViewer past radar frames are displayed as radar (not satellite), with a timeline and play/pause. Missing tiles are explicitly reported as unavailable; blank areas are not described as rain-free.
- Homepage entry point added. The existing weather map satellite basemap now uses NASA GIBS rather than the previous Esri World Imagery tile endpoint.
- Old RainViewer infrared/satellite overlay is disabled because the API transition removed satellite IR data from 1 January 2026.

## Provider constraints
- NASA GIBS documents public WMTS/XYZ-style access and time dimensions. Many LANCE visualizations may be available within about 3.5 hours, but not all products are real-time. The UI shows the selected UTC date and explains that it is not an exact acquisition timestamp.
- RainViewer's current free API is for personal, educational and small-scale community use, without SLA; it is not intended for high-volume commercial applications. Confirm suitability with RainViewer before using it in a monetized/high-traffic production deployment. Its current public API provides past radar frames (2 hours, 10-minute intervals); satellite IR and nowcast were discontinued from 2026-01-01.
- Copernicus Sentinel-2 is linked through the official Copernicus Browser. Sentinel imagery is Earth-observation imagery, not real-time weather imagery. CDSE services have free user quotas; API usage may require account setup and is quota-limited.
- EUMETView is linked as the official Meteosat viewer. No undocumented EUMETSAT tile endpoint or unverified redistribution permission is assumed. EUMETSAT content can have product-specific terms; check the exact data policy before embedding/republication.

## Not represented as completed
- Automated cloud/dust/storm analysis, Sentinel-2 in-map rendering, and EUMETSAT in-map tile integration are not claimed as implemented. These require verified product endpoints, access policies, timestamps and any account/quota requirements.
- Morocco radar coverage has not been verified as comprehensive. RainViewer frames may be missing or sparse over Morocco.

## Validation
A local TypeScript/Next.js build could not be run because dependency installation did not complete before timeout. Run `npm install`, `npm run typecheck`, and `npm run build` in the project environment before deployment. Test provider tiles and date availability from the target hosting region.
