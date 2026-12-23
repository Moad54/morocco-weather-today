import { CITIES, City } from "./cities";
import type { Lang } from "./i18n";

/**
 * Automatic "your city" detection, fully client-side:
 * 1. Browser Geolocation API (precise, with the visitor's permission).
 * 2. Free IP geolocation fallback (ipwho.is, then ipapi.co) — approximate, city-level.
 * 3. Nearest of the 76 Moroccan cities (haversine) becomes the active city;
 *    the detected place name comes from OpenStreetMap Nominatim reverse geocoding.
 * Precise coordinates never leave the browser except to those free lookup
 * services for the name/IP match; nothing is stored server-side. The result is
 * cached in localStorage so repeat visits don't re-ask or re-call.
 */

export type LocSource = "gps" | "ip";
export interface Detected {
  lat: number; lon: number;
  place: string | null;      // reverse-geocoded place name, if available
  cityId: string;            // nearest Moroccan city in CITIES
  distKm: number;            // distance to that city
  inMorocco: boolean;
  source: LocSource;
  ts: number;
}

// v2 keys: v1 could cache a wrong IP-based city (Moroccan mobile/ISP IPs
// often geolocate to Casablanca) and present it as "your city" for 6 h.
const CACHE_KEY = "mw24-loc-v2";
const CACHE_TTL = 6 * 60 * 60 * 1000; // 6 h, GPS results only
const IP_CACHE_TTL = 30 * 60 * 1000; // IP results are approximate: 30 min max
export const MANUAL_KEY = "mw24-city-manual-v2";

/** Drop v1 keys so phones with a wrong cached/manual city re-detect. */
export function dropLegacyKeys() {
  try { localStorage.removeItem("mw24-loc"); localStorage.removeItem("mw24-city-manual"); } catch { /* private mode */ }
}

export function haversineKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180;
  const dLa = (bLat - aLat) * r, dLo = (bLon - aLon) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLo / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function nearestCity(lat: number, lon: number): { city: City; distKm: number } {
  let best = CITIES[0], bestD = Infinity;
  for (const c of CITIES) {
    const d = haversineKm(lat, lon, c.lat, c.lon);
    if (d < bestD) { bestD = d; best = c; }
  }
  return { city: best, distKm: bestD };
}

/** Rough Morocco bounding box, including the southern provinces. */
const inMoroccoBox = (lat: number, lon: number) => lat >= 20.7 && lat <= 36.1 && lon >= -17.4 && lon <= -0.8;

export function readCache(): Detected | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Detected;
    if (!d || typeof d.lat !== "number" || Date.now() - d.ts > (d.source === "gps" ? CACHE_TTL : IP_CACHE_TTL)) return null;
    if (!CITIES.some((c) => c.id === d.cityId)) return null;
    return d;
  } catch { return null; }
}

function saveCache(d: Detected) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(d)); } catch { /* private mode */ }
}

function gpsPosition(): Promise<{ lat: number; lon: number }> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("unsupported"));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      (e) => reject(e),
      { timeout: 12000, maximumAge: 0 },
    );
  });
}

async function ipPosition(): Promise<{ lat: number; lon: number; place: string | null; country: string | null }> {
  // ipwho.is — free, no key (verified live). ipapi.co as second fallback.
  try {
    const r = await fetch("https://ipwho.is/");
    if (r.ok) {
      const j = await r.json();
      if (j && j.success !== false && typeof j.latitude === "number" && typeof j.longitude === "number") {
        return { lat: j.latitude, lon: j.longitude, place: typeof j.city === "string" ? j.city : null, country: typeof j.country_code === "string" ? j.country_code : null };
      }
    }
  } catch { /* fall through */ }
  const r = await fetch("https://ipapi.co/json/");
  if (!r.ok) throw new Error("ip-geo failed");
  const j = await r.json();
  if (!j || j.error || typeof j.latitude !== "number" || typeof j.longitude !== "number") throw new Error("ip-geo failed");
  return { lat: j.latitude, lon: j.longitude, place: typeof j.city === "string" ? j.city : null, country: typeof j.country_code === "string" ? j.country_code : null };
}

/** Place name from OpenStreetMap Nominatim (light use, cached with the result). */
async function reverseName(lat: number, lon: number, lang: Lang): Promise<string | null> {
  try {
    const p = new URLSearchParams({ lat: String(lat), lon: String(lon), format: "json", zoom: "10", "accept-language": lang });
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?${p}`);
    if (!r.ok) return null;
    const j = await r.json();
    const a = j?.address ?? {};
    const name = a.city || a.town || a.village || a.municipality || a.county || j?.name;
    return typeof name === "string" && name ? name : null;
  } catch { return null; }
}

export type DetectStage = "asking" | "ip";

/**
 * Detect the visitor's city. `onStage` lets the UI explain what is happening
 * while the browser permission prompt is up. Throws only if every route fails.
 */
export async function detectCity(lang: Lang, onStage?: (s: DetectStage) => void, force = false, gpsOnly = false): Promise<Detected> {
  if (!force) {
    const cached = readCache();
    if (cached) return cached;
  }
  let lat: number, lon: number, source: LocSource, place: string | null = null, country: string | null = null;
  try {
    onStage?.("asking");
    ({ lat, lon } = await gpsPosition());
    source = "gps";
  } catch (e) {
    if (gpsOnly) throw e;
    onStage?.("ip");
    ({ lat, lon, place, country } = await ipPosition());
    source = "ip";
  }
  if (!place) place = await reverseName(lat, lon, lang);
  const { city, distKm } = nearestCity(lat, lon);
  const detected: Detected = {
    lat, lon, place, cityId: city.id, distKm: Math.round(distKm),
    inMorocco: country ? country === "MA" : inMoroccoBox(lat, lon),
    source, ts: Date.now(),
  };
  saveCache(detected);
  return detected;
}
