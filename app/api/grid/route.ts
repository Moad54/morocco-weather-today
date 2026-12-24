// Server-cached Open-Meteo hourly forecast grid over all of North Africa
// (Morocco, Western Sahara, Algeria, Tunisia, Libya, Egypt, Mauritania).
// One upstream fetch per model+group per 2 h shared by all visitors (in-memory
// stale cache + Next data cache + CDN); stale grid served on upstream 429.
// Values are model forecasts, not station observations. Nulls are preserved where a model lacks a variable.
import { cached } from "@/lib/serverCache";

export const dynamic = "force-dynamic";

const MODELS = new Set(["best_match", "ecmwf_ifs025", "gfs_seamless", "icon_seamless"]);
const GROUPS: Record<string, string[]> = {
  main: ["temperature_2m", "precipitation", "cloud_cover", "wind_speed_10m", "wind_direction_10m"],
  extra: ["apparent_temperature", "snowfall", "wind_gusts_10m", "pressure_msl", "relative_humidity_2m", "visibility"],
  upper: ["snow_depth", "freezing_level_height", "cape", "weather_code"],
};
// Rows run north -> south (row 0 = lat1), columns west -> east.
// North Africa bbox, 16x29 = 464 points (~1.5° lat / 1.9° lon spacing).
// Quota math: one fetch per model+group per 2 h shared by all visitors;
// Open-Meteo weights multi-location calls, so a group fetch is roughly
// 464 locations x 5 vars x 5 days ~ 80 weighted calls, ~1k/day/group worst case.
const G = { lat0: 15, lat1: 37.5, lon0: -17.5, lon1: 35, nLat: 16, nLon: 29 };

export async function GET(req: Request) {
  const url = new URL(req.url);
  const model = url.searchParams.get("model") ?? "best_match";
  const group = url.searchParams.get("group") ?? "main";
  if (!MODELS.has(model) || !(group in GROUPS)) {
    return Response.json({ error: "bad-params" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  const vars = GROUPS[group];
  const latitude: string[] = [], longitude: string[] = [];
  for (let r = 0; r < G.nLat; r++)
    for (let c = 0; c < G.nLon; c++) {
      latitude.push((G.lat1 - ((G.lat1 - G.lat0) * r) / (G.nLat - 1)).toFixed(3));
      longitude.push((G.lon0 + ((G.lon1 - G.lon0) * c) / (G.nLon - 1)).toFixed(3));
    }
  const chunk = async (lats: string[], lons: string[]) => {
    const p = new URLSearchParams({
      latitude: lats.join(","), longitude: lons.join(","),
      hourly: vars.join(","), forecast_days: "4", past_days: "1",
      timezone: "Africa/Casablanca", wind_speed_unit: "kmh",
    });
    if (model !== "best_match") p.set("models", model);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetch(`https://api.open-meteo.com/v1/forecast?${p}`, { next: { revalidate: 7200 } });
        if (r.ok) {
          const j: unknown = await r.json();
          return (Array.isArray(j) ? j : [j]) as { hourly?: Record<string, (number | null)[] | string[]> }[];
        }
        if (r.status !== 429 && r.status < 500) break;
      } catch { /* retry once below */ }
      if (attempt === 0) await new Promise((res) => setTimeout(res, 1200));
    }
    throw new Error("upstream");
  };
  try {
    const { data: payload, updatedAt, stale } = await cached(`grid-na:${model}:${group}`, 2 * 3600 * 1000, async () => {
    // 464 points in sequential chunks of 58: parallel bursts triggered
    // upstream 429s (upper group returned 502 in production 2026-12-24).
    const parts: Awaited<ReturnType<typeof chunk>>[] = [];
    for (let i = 0; i < latitude.length; i += 58)
      parts.push(await chunk(latitude.slice(i, i + 58), longitude.slice(i, i + 58)));
    const rows = parts.flat();
    if (rows.length !== latitude.length || !rows.every((x) => x.hourly && Array.isArray(x.hourly.time))) throw new Error("shape");
    const times = rows[0].hourly!.time as string[];
    const out: Record<string, (number | null)[][]> = {};
    for (const v of vars) {
      out[v] = times.map((_, h) =>
        rows.map((x) => {
          const a = x.hourly![v] as (number | null)[] | undefined;
          const val = a ? a[h] : null;
          return typeof val === "number" && Number.isFinite(val) ? Math.round(val * 10) / 10 : null;
        }),
      );
    }
    return { model, group, ...G, times, vars: out };
    });
    return Response.json(
      { ...payload, updatedAt, stale },
      { headers: { "Cache-Control": "public, s-maxage=7200, stale-while-revalidate=86400" } },
    );
  } catch {
    return Response.json({ error: "grid-unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
