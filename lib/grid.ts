// Client helpers for the hourly forecast grid served by /api/grid (Open-Meteo model data).
export interface GridData {
  model: string;
  group: string;
  lat0: number; lat1: number; lon0: number; lon1: number;
  nLat: number; nLon: number;
  times: string[];
  vars: Record<string, (number | null)[][]>;
  /** Client epoch ms when this grid was fetched (for the "last updated" label). */
  fetchedAt?: number;
  /** Server epoch ms when the upstream grid was fetched; stale=true if served from cache after an upstream failure. */
  updatedAt?: number;
  stale?: boolean;
}

export async function fetchGrid(model: string, group: string, signal?: AbortSignal): Promise<GridData> {
  const r = await fetch(`/api/grid?model=${encodeURIComponent(model)}&group=${encodeURIComponent(group)}`, { signal });
  if (!r.ok) throw new Error(`grid ${r.status}`);
  const j = (await r.json()) as GridData;
  if (!j || !Array.isArray(j.times) || !j.vars || !(j.nLat > 0) || !(j.nLon > 0)) throw new Error("grid shape");
  j.fetchedAt = Date.now();
  return j;
}

/** Bilinear space + linear time sample. Null outside the grid bbox or where the model has no data. */
export function sampleVar(g: GridData, varName: string, hourFloat: number, lat: number, lon: number): number | null {
  const series = g.vars[varName];
  if (!series || !series.length) return null;
  const y = ((g.lat1 - lat) / (g.lat1 - g.lat0)) * (g.nLat - 1);
  const x = ((lon - g.lon0) / (g.lon1 - g.lon0)) * (g.nLon - 1);
  if (x < 0 || y < 0 || x > g.nLon - 1 || y > g.nLat - 1) return null;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, g.nLon - 1), y1 = Math.min(y0 + 1, g.nLat - 1);
  const fx = x - x0, fy = y - y0;
  const at = (h: number): number | null => {
    const row = series[Math.max(0, Math.min(series.length - 1, h))];
    if (!row) return null;
    const corners: [number | null, number][] = [
      [row[y0 * g.nLon + x0], (1 - fx) * (1 - fy)],
      [row[y0 * g.nLon + x1], fx * (1 - fy)],
      [row[y1 * g.nLon + x0], (1 - fx) * fy],
      [row[y1 * g.nLon + x1], fx * fy],
    ];
    let sum = 0, w = 0;
    for (const [v, weight] of corners) if (v != null && weight > 0) { sum += v * weight; w += weight; }
    return w > 0 ? sum / w : null;
  };
  const h0 = Math.floor(hourFloat), f = hourFloat - h0;
  const a = at(h0), b = at(h0 + 1);
  if (a == null) return b;
  if (b == null || f === 0) return a;
  return a + (b - a) * f;
}

/** Wind vector [u east, v north] in km/h at a point/time, from speed + direction-from. */
export function sampleWindUV(g: GridData, hourFloat: number, lat: number, lon: number): [number, number] | null {
  const sp = sampleVar(g, "wind_speed_10m", hourFloat, lat, lon);
  const dir = sampleVar(g, "wind_direction_10m", hourFloat, lat, lon);
  if (sp == null || dir == null) return null;
  const r = (dir * Math.PI) / 180;
  return [-sp * Math.sin(r), -sp * Math.cos(r)];
}

/** Index (float) into grid times for "now" in Africa/Casablanca (grid times are local ISO strings). */
export function nowIndex(g: GridData): number {
  const now = new Date().toLocaleString("sv-SE", { timeZone: "Africa/Casablanca" }).replace(" ", "T");
  const i = g.times.findIndex((t) => t > now);
  if (i <= 0) return 0;
  const t0 = Date.parse(g.times[i - 1]), t1 = Date.parse(g.times[i]);
  const tn = Date.parse(now.slice(0, 16));
  return i - 1 + Math.min(1, Math.max(0, (tn - t0) / (t1 - t0)));
}
