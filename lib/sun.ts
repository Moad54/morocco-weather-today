// Real solar position math (NOAA low-precision algorithm) for the day/night
// terminator shading, like Windy. No external data needed.

const RAD = Math.PI / 180;

/** Subsolar point (lat/lon where the sun is overhead) for a UTC instant. */
export function subsolarPoint(date: Date): { lat: number; lon: number } {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const doy = Math.floor((date.getTime() - start) / 86400000);
  const utcHours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  // Fractional year (radians)
  const g = ((2 * Math.PI) / 365) * (doy - 1 + (utcHours - 12) / 24);
  // Solar declination (radians)
  const decl =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  // Equation of time (minutes)
  const eqTime =
    229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) -
      0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  // Subsolar longitude: solar noon at lon where local solar time = 12:00
  const lon = -15 * (utcHours - 12 + eqTime / 60);
  return { lat: decl / RAD, lon: ((lon + 540) % 360) - 180 };
}

/** sin(solar elevation) at a point: >0 day, <0 night, 0 at terminator. */
export function sinSolarElevation(lat: number, lon: number, sub: { lat: number; lon: number }): number {
  const phi = lat * RAD, delta = sub.lat * RAD, h = (lon - sub.lon) * RAD;
  return Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.cos(h);
}

/** Night-shading alpha 0..1 (smooth twilight band around the terminator). */
export function nightAlpha(lat: number, lon: number, sub: { lat: number; lon: number }): number {
  const s = sinSolarElevation(lat, lon, sub);
  // Full night below about -6 degrees elevation (civil twilight end)
  const a = (0.02 - s) / 0.14;
  return Math.max(0, Math.min(1, a));
}
