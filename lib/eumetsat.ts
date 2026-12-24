// EUMETSAT EUMETView public WMS — geostationary Meteosat/MTG imagery over
// Europe/Africa, no API key, CORS-enabled (verified live 2026-12-24:
// GetCapabilities 200; GeoColour GetMap 200 with real bright imagery).
// MTG FCI GeoColour RGB (day) + IR10.5 HRFI (night), 10-minute cadence.
// Attribution required: "Imagery © EUMETSAT".
export const EUMET_WMS = "https://view.eumetsat.int/geoserver/wms";
export const EUMET_ATTRIBUTION = "Imagery © EUMETSAT · EUMETView";
export const EUMET_LAYERS = {
  day: "mtg_fd:rgb_geocolour", // Geo Colour RGB — MTG-I 0°, PT10M
  night: "mtg_fd:ir105_hrfi", // FCI IR10.5 HRFI — MTG-I 0°, PT10M
} as const;
export const EUMET_STEP_MIN = 10;
export const EUMET_FRAMES = 19; // last ~3 hours of 10-minute frames

const floorStep = (ms: number) => Math.floor(ms / (EUMET_STEP_MIN * 60000)) * EUMET_STEP_MIN * 60000;
export const eumetTimeISO = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/** Small GetMap probe URL over North Africa for one frame time. */
export const eumetProbeUrl = (layer: string, ms: number) =>
  `${EUMET_WMS}?service=WMS&version=1.1.1&request=GetMap&layers=${encodeURIComponent(layer)}&styles=&format=image/png&transparent=true&srs=EPSG:3857&bbox=-1950000,1700000,3900000,4500000&width=256&height=128&time=${eumetTimeISO(ms)}`;

const cache = new Map<string, Promise<number | null>>();

/** Latest frame time (ms epoch) with real imagery, stepping back up to 2h.
 *  A missing frame returns a tiny/blank PNG, so require real image bytes.
 *  Returns null if EUMETView is unreachable (caller falls back to GIBS). */
export function probeEumetLatest(night: boolean): Promise<number | null> {
  const layer = night ? EUMET_LAYERS.night : EUMET_LAYERS.day;
  const hit = cache.get(layer);
  if (hit) return hit;
  const p = (async () => {
    // Imagery typically lands 10–30 min after observation; start 10 min back.
    const start = floorStep(Date.now() - 10 * 60000);
    for (let back = 0; back <= 12; back++) {
      const t = start - back * EUMET_STEP_MIN * 60000;
      try {
        const r = await fetch(eumetProbeUrl(layer, t));
        if (!r.ok) continue;
        const blob = await r.blob();
        if (blob.type.startsWith("image/") && blob.size > 8000) return t;
      } catch { /* keep stepping back */ }
    }
    return null;
  })();
  cache.set(layer, p);
  return p;
}
