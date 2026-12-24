// NASA GIBS (Global Imagery Browse Services) free WMTS layers — no API key.
// Daily MODIS/VIIRS products; publication lag varies (sometimes days to weeks),
// so callers must probe for the most recent date that actually has imagery
// instead of assuming yesterday exists. Never fabricate a date.
export interface GibsLayer { layer: string; ext: "jpg" | "png"; max: number }

export const GIBS: Record<string, GibsLayer> = {
  terra: { layer: "MODIS_Terra_CorrectedReflectance_TrueColor", ext: "jpg", max: 9 },
  aqua: { layer: "MODIS_Aqua_CorrectedReflectance_TrueColor", ext: "jpg", max: 9 },
  viirs: { layer: "VIIRS_SNPP_CorrectedReflectance_TrueColor", ext: "jpg", max: 9 },
  ir: { layer: "MODIS_Aqua_Brightness_Temp_Band31_Day", ext: "png", max: 7 },
  wv: { layer: "MODIS_Aqua_Water_Vapor_5km_Day", ext: "png", max: 6 },
};

export const gibsUrl = (g: GibsLayer, date: string) =>
  `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${g.layer}/default/${date}/GoogleMapsCompatible_Level${g.max}/{z}/{y}/{x}.${g.ext}`;

export const ymdUTC = (d: Date) => d.toISOString().slice(0, 10);
export const daysAgoUTC = (n: number) => ymdUTC(new Date(Date.now() - n * 86400000));

const cache = new Map<string, Promise<string | null>>();

/** Most recent date (up to 45 days back) with real GIBS imagery over Morocco
 *  (probe tile z5/y12/x15). GIBS serves 200 blank placeholder tiles (~934 B)
 *  for missing dates, so require real image bytes — never label a fake date. */
export function probeGibsLatest(g: GibsLayer): Promise<string | null> {
  const key = g.layer;
  const hit = cache.get(key);
  if (hit) return hit;
  const p = (async () => {
    for (let back = 0; back <= 45; back++) {
      const d = daysAgoUTC(back);
      try {
        const r = await fetch(gibsUrl(g, d).replace("{z}", "5").replace("{y}", "12").replace("{x}", "15"));
        if (!r.ok) continue;
        const blob = await r.blob();
        if (blob.type.startsWith("image/") && blob.size > 4000) return d;
      } catch { /* keep probing older dates */ }
    }
    return null;
  })();
  cache.set(key, p);
  return p;
}
